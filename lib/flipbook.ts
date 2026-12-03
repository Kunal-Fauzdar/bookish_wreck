import type { PDFDocumentProxy } from "./pdf";

export type TurnSource = "user" | "narrator" | "jump" | "open" | "layout";

type Elements = {
  desk: HTMLElement;
  book: HTMLElement;
  left: HTMLElement;
  right: HTMLElement;
};

type RenderedPage = HTMLCanvasElement & { cssW: number; cssH: number };

/** Width of the leather binding around the pages — keep in sync with --bind in globals.css. */
const BIND = 14;
const NARROW_BREAKPOINT = 820;
const MAX_CACHED_PAGES = 14;
const MAX_CACHED_PAGES_ZOOMED = 6;
/** Longest side of a rendered page bitmap, so deep zoom doesn't exhaust memory. */
const MAX_CANVAS_SIDE = 3200;

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;
export type LayoutPreference = "auto" | "single";

/**
 * Renders a PDF as a bound book and animates page turns.
 * Wide screens show a two-page spread ([1,2], [3,4], …); narrow screens show one page.
 * The DOM inside the page slots is managed here, not by React.
 */
export class FlipBook {
  page = 1;
  mode: "spread" | "single" = "spread";
  /** 1 = pages fit the desk; larger values enlarge them and the desk scrolls. */
  zoom = 1;
  /** "single" shows one page at a time even on wide screens. */
  layout: LayoutPreference = "auto";
  /** True when the desk is too narrow for a two-page spread. */
  narrow = false;

  private doc: PDFDocumentProxy | null = null;
  private busy = false;
  private waiters: Array<() => void> = [];
  private pageW = 0;
  private pageH = 0;
  private aspect = Math.SQRT2;
  private cache = new Map<number, Promise<RenderedPage>>();
  private readingPage: number | null = null;
  private resizeObserver: ResizeObserver;
  private resizeTimer: ReturnType<typeof setTimeout> | undefined;
  private prefetchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private els: Elements,
    private onChange: (page: number, source: TurnSource) => void,
  ) {
    this.resizeObserver = new ResizeObserver(() => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => void this.relayout(), 150);
    });
    this.resizeObserver.observe(els.desk);
  }

  get numPages(): number {
    return this.doc?.numPages ?? 0;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  async open(doc: PDFDocumentProxy, startPage: number): Promise<void> {
    this.doc = doc;
    const first = await doc.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    this.aspect = vp.height / vp.width;
    this.computeLayout();
    this.page = this.normalize(startPage);
    await this.locked(() => this.show());
    this.onChange(this.page, "open");
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    clearTimeout(this.resizeTimer);
    clearTimeout(this.prefetchTimer);
    this.doc = null;
    this.cache.clear();
    this.els.left.replaceChildren();
    this.els.right.replaceChildren();
    this.els.book.querySelectorAll(".leaf").forEach((l) => l.remove());
  }

  visiblePages(): number[] {
    const pages = this.mode === "spread" ? [this.page, this.page + 1] : [this.page];
    return pages.filter((p) => p >= 1 && p <= this.numPages);
  }

  isVisible(n: number): boolean {
    return this.visiblePages().includes(n);
  }

  canTurn(dir: 1 | -1): boolean {
    if (!this.doc) return false;
    const target = this.page + dir * this.step();
    return target >= 1 && target <= this.numPages;
  }

  whenIdle(): Promise<void> {
    return this.busy ? new Promise((r) => this.waiters.push(r)) : Promise.resolve();
  }

  markReading(n: number | null): void {
    this.readingPage = n;
    for (const slot of [this.els.left, this.els.right]) {
      slot.classList.toggle("is-reading", n !== null && slot.dataset.page === String(n));
    }
  }

  /** Re-renders the pages at a new zoom level (sharp, not a blurry CSS scale). */
  async setZoom(z: number): Promise<void> {
    const next = Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) * 100) / 100;
    if (next === this.zoom) return;
    this.zoom = next;
    await this.relayout();
  }

  async setLayout(layout: LayoutPreference): Promise<void> {
    if (layout === this.layout) return;
    this.layout = layout;
    await this.relayout();
  }

  async goTo(n: number, source: TurnSource = "jump"): Promise<void> {
    if (!this.doc) return;
    const target = this.normalize(n);
    if (target === this.page) return;
    while (this.busy) await this.whenIdle();
    this.page = target;
    await this.locked(() => this.show());
    this.onChange(this.page, source);
  }

  /** Turns a leaf forwards (1) or backwards (-1) with the flip animation. */
  async flip(dir: 1 | -1, source: TurnSource = "user"): Promise<boolean> {
    if (!this.doc || this.busy || !this.canTurn(dir)) return false;
    const p = this.page;
    const target = p + dir * this.step();
    const { left, right } = this.els;

    const ok = await this.locked(async () => {
      if (this.mode === "spread") {
        if (dir > 0) {
          const [front, back, under] = await Promise.all([this.node(p + 1), this.node(p + 2), this.node(p + 3)]);
          if (!this.doc) return false;
          const leaf = this.makeLeaf("right", front, back);
          this.fill(right, under, p + 3);
          await this.animate(leaf, "turning-next");
          this.fill(left, back, p + 2);
          leaf.remove();
        } else {
          const [front, back, under] = await Promise.all([this.node(p), this.node(p - 1), this.node(p - 2)]);
          if (!this.doc) return false;
          const leaf = this.makeLeaf("left", front, back);
          this.fill(left, under, p - 2);
          await this.animate(leaf, "turning-prev");
          this.fill(right, back, p - 1);
          leaf.remove();
        }
      } else if (dir > 0) {
        const [front, under] = await Promise.all([this.node(p), this.node(p + 1)]);
        if (!this.doc) return false;
        const leaf = this.makeLeaf("single", front, null);
        this.fill(right, under, p + 1);
        await this.animate(leaf, "turning-next");
        leaf.remove();
      } else {
        const front = await this.node(p - 1);
        if (!this.doc) return false;
        const leaf = this.makeLeaf("single", front, null);
        await this.animate(leaf, "turning-back-in");
        this.fill(right, front, p - 1);
        leaf.remove();
      }
      this.page = target;
      return true;
    });

    if (ok) {
      this.markReading(this.readingPage);
      this.schedulePrefetch();
      this.onChange(this.page, source);
    }
    return Boolean(ok);
  }

  // ───────────────────────── internals ─────────────────────────

  private step(): number {
    return this.mode === "spread" ? 2 : 1;
  }

  private normalize(n: number): number {
    const max = Math.max(1, this.numPages);
    let p = Math.min(Math.max(1, Math.floor(n) || 1), max);
    if (this.mode === "spread" && p % 2 === 0) p -= 1; // spreads start on odd pages
    return p;
  }

  private async locked<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    try {
      return await fn();
    } catch (err) {
      if (this.doc) console.error("[FlipBook]", err);
      return undefined;
    } finally {
      this.busy = false;
      const waiting = this.waiters.splice(0);
      waiting.forEach((w) => w());
    }
  }

  private async relayout(): Promise<void> {
    if (!this.doc) return;
    while (this.busy) await this.whenIdle();
    const before = { mode: this.mode, w: this.pageW, h: this.pageH };
    this.computeLayout();
    if (before.mode === this.mode && before.w === this.pageW && before.h === this.pageH) return;
    this.cache.clear();
    const normalized = this.normalize(this.page);
    this.page = normalized;
    await this.locked(() => this.show());
    this.onChange(this.page, "layout");
  }

  private computeLayout(): void {
    const rect = this.els.desk.getBoundingClientRect();
    this.narrow = rect.width < NARROW_BREAKPOINT;
    this.mode = this.narrow || this.layout === "single" ? "single" : "spread";
    const cols = this.mode === "spread" ? 2 : 1;
    const sideRoom = this.narrow ? 24 : 200;
    const verticalRoom = this.narrow ? 96 : 84;
    const availW = Math.max(120, rect.width - sideRoom - BIND * 2);
    const availH = Math.max(160, rect.height - verticalRoom - BIND * 2);
    let w = Math.floor(availW / cols);
    let h = Math.floor(w * this.aspect);
    if (h > availH) {
      h = Math.floor(availH);
      w = Math.floor(h / this.aspect);
    }
    this.pageW = Math.floor(w * this.zoom);
    this.pageH = Math.floor(h * this.zoom);
  }

  /** Size changes are applied only once the new pages are rendered, so nothing jumps meanwhile. */
  private applyLayout(): void {
    const { book } = this.els;
    book.style.setProperty("--page-w", `${this.pageW}px`);
    book.style.setProperty("--page-h", `${this.pageH}px`);
    book.classList.toggle("single", this.mode === "single");
    book.classList.toggle("zoomed", this.zoom > 1);
  }

  private async show(): Promise<void> {
    const p = this.page;
    if (this.mode === "spread") {
      const [a, b] = await Promise.all([this.node(p), this.node(p + 1)]);
      if (!this.doc || p !== this.page) return;
      this.applyLayout();
      this.fill(this.els.left, a, p);
      this.fill(this.els.right, b, p + 1);
    } else {
      const a = await this.node(p);
      if (!this.doc || p !== this.page) return;
      this.applyLayout();
      this.fill(this.els.left, null, 0);
      this.fill(this.els.right, a, p);
    }
    this.markReading(this.readingPage);
    this.schedulePrefetch();
  }

  private render(n: number): Promise<RenderedPage> {
    const hit = this.cache.get(n);
    if (hit) {
      this.cache.delete(n); // refresh LRU position
      this.cache.set(n, hit);
      return hit;
    }
    const doc = this.doc!;
    const { pageW, pageH } = this;
    const job = (async () => {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const fit = Math.min(pageW / base.width, pageH / base.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const longest = Math.max(base.width, base.height);
      const scale = Math.min(fit * dpr, MAX_CANVAS_SIDE / longest);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas") as RenderedPage;
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await page.render({ canvas, viewport }).promise;
      canvas.cssW = base.width * fit;
      canvas.cssH = base.height * fit;
      return canvas;
    })();
    job.catch(() => this.cache.delete(n));
    this.cache.set(n, job);
    const limit = this.zoom > 1.5 ? MAX_CACHED_PAGES_ZOOMED : MAX_CACHED_PAGES;
    while (this.cache.size > limit) {
      this.cache.delete(this.cache.keys().next().value as number);
    }
    return job;
  }

  /** A fresh, displayable copy of page n (or null for a blank endpaper). */
  private async node(n: number): Promise<HTMLCanvasElement | null> {
    if (!this.doc || n < 1 || n > this.numPages) return null;
    const src = await this.render(n);
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    c.getContext("2d")?.drawImage(src, 0, 0);
    c.style.width = `${src.cssW}px`;
    c.style.height = `${src.cssH}px`;
    c.setAttribute("aria-hidden", "true");
    return c;
  }

  private fill(slot: HTMLElement, node: HTMLCanvasElement | null, n: number): void {
    slot.replaceChildren();
    const valid = n >= 1 && n <= this.numPages;
    if (valid) slot.dataset.page = String(n);
    else delete slot.dataset.page;
    slot.classList.toggle("blank", !node);
    if (node) slot.append(node);
  }

  private makeLeaf(kind: "left" | "right" | "single", front: HTMLElement | null, back: HTMLElement | null) {
    const leaf = document.createElement("div");
    leaf.className = `leaf leaf-${kind}`;
    const faceFront = document.createElement("div");
    const faceBack = document.createElement("div");
    // A right-hand leaf shows a recto on its front and a verso on its back; a left-hand leaf the reverse.
    faceFront.className = `face front ${kind === "left" ? "as-left" : "as-right"}`;
    faceBack.className = `face back ${kind === "left" ? "as-right" : "as-left"}`;
    if (front) faceFront.append(front);
    else faceFront.classList.add("blank");
    if (back) faceBack.append(back);
    else faceBack.classList.add("blank");
    leaf.append(faceFront, faceBack);
    this.els.book.append(leaf);
    return leaf;
  }

  private animate(el: HTMLElement, cls: string): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      el.addEventListener("animationend", (e) => {
        if (e.target === el) finish();
      });
      setTimeout(finish, 1500); // safety net if the event never fires
      requestAnimationFrame(() => el.classList.add(cls));
    });
  }

  private schedulePrefetch(): void {
    clearTimeout(this.prefetchTimer);
    this.prefetchTimer = setTimeout(() => {
      if (!this.doc) return;
      const s = this.step();
      const wanted = [this.page + s, this.page + s + 1, this.page - s, this.page - s + 1];
      for (const n of wanted) {
        if (n >= 1 && n <= this.numPages) this.render(n).catch(() => {});
      }
    }, 250);
  }
}
