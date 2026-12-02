export type NarratorState = "idle" | "playing" | "paused";

/** What the narrator needs from the open book. */
export interface NarratorHost {
  pageCount(): number;
  firstVisiblePage(): number;
  isVisible(page: number): boolean;
  /** Turn forward so the next page becomes visible; resolves false if it could not. */
  turnForward(): Promise<boolean>;
  getText(page: number): Promise<string>;
  markReading(page: number | null): void;
}

const MAX_CHUNK = 220; // Chrome cuts off long utterances, so speak sentence-sized pieces

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

/** Sorts voices so British English comes first, then other English, then the rest. */
export function rankVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const rank = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.toLowerCase().replace("_", "-");
    if (lang === "en-gb") return 0;
    if (lang.startsWith("en")) return 1;
    return 2;
  };
  return [...voices].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export function chunkText(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?;:]+[.!?;:]*["'”’)\]]*\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = "";
  };
  for (const s of sentences) {
    if (cur && (cur + s).length > MAX_CHUNK) push();
    if (s.length > MAX_CHUNK) {
      for (const word of s.split(" ")) {
        if (cur && (cur + " " + word).length > MAX_CHUNK) push();
        cur += word + " ";
      }
    } else {
      cur += s;
    }
  }
  push();
  return out;
}

/**
 * Reads the book aloud page by page using the Web Speech API, turning leaves as it goes.
 * Pausing cancels speech and remembers the sentence, which is more reliable across browsers
 * than speechSynthesis.pause().
 */
export class Narrator {
  state: NarratorState = "idle";
  status = "";
  voiceURI: string | null = null;
  rate = 1;

  private gen = 0;
  private chunks: string[] = [];
  private idx = 0;
  private page = 0;
  private emptyRun = 0;

  constructor(
    private host: NarratorHost,
    private onUpdate: () => void,
  ) {}

  play(): void {
    if (this.state === "paused" && this.chunks.length) {
      this.set("playing", `Reading page ${this.page} of ${this.host.pageCount()}`);
      this.speak(this.gen);
      return;
    }
    void this.start(this.host.firstVisiblePage());
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.gen++;
    window.speechSynthesis.cancel();
    this.set("paused", `Paused on page ${this.page}`);
  }

  stop(message = ""): void {
    this.gen++;
    if (speechSupported()) window.speechSynthesis.cancel();
    this.chunks = [];
    this.host.markReading(null);
    this.set("idle", message);
  }

  /** Called when the reader turns pages by hand. */
  onManualTurn(): void {
    if (this.state === "playing") void this.start(this.host.firstVisiblePage());
    else if (this.state === "paused") this.stop("");
  }

  private async start(page: number): Promise<void> {
    const g = ++this.gen;
    window.speechSynthesis.cancel();
    this.emptyRun = 0;
    this.set("playing", "Clearing the throat…");
    await new Promise((r) => setTimeout(r, 80)); // Chrome can drop a speak() issued right after cancel()
    if (g === this.gen) await this.loadPage(page, g);
  }

  private async loadPage(page: number, g: number): Promise<void> {
    this.page = page;
    this.host.markReading(page);
    this.set("playing", `Reading page ${page} of ${this.host.pageCount()}`);
    let text = "";
    try {
      text = await this.host.getText(page);
    } catch {
      text = "";
    }
    if (g !== this.gen) return;
    this.chunks = chunkText(text);
    this.idx = 0;
    if (!this.chunks.length) {
      if (++this.emptyRun >= 3) {
        this.stop("These pages hold no readable text — they may be scanned images.");
        return;
      }
      await this.advance(g);
      return;
    }
    this.emptyRun = 0;
    this.speak(g);
  }

  private speak(g: number): void {
    const u = new SpeechSynthesisUtterance(this.chunks[this.idx]);
    const voice = window.speechSynthesis.getVoices().find((v) => v.voiceURI === this.voiceURI);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = "en-GB";
    }
    u.rate = this.rate;
    u.onend = () => {
      if (g !== this.gen || this.state !== "playing") return;
      this.idx++;
      if (this.idx < this.chunks.length) this.speak(g);
      else void this.advance(g);
    };
    u.onerror = (e) => {
      if (g !== this.gen || e.error === "interrupted" || e.error === "canceled") return;
      this.stop(`The narrator faltered (${e.error}).`);
    };
    window.speechSynthesis.speak(u);
  }

  private async advance(g: number): Promise<void> {
    const next = this.page + 1;
    if (next > this.host.pageCount()) {
      this.stop("Finis — you have reached the end of the volume.");
      return;
    }
    if (!this.host.isVisible(next)) {
      const turned = await this.host.turnForward();
      if (g !== this.gen) return;
      if (!turned) {
        this.stop("");
        return;
      }
    }
    await this.loadPage(next, g);
  }

  private set(state: NarratorState, status: string): void {
    this.state = state;
    this.status = status;
    this.onUpdate();
  }
}
