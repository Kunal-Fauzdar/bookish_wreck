"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { downloadPdf, getBook, saveProgress, type Book } from "@/lib/books";
import { FlipBook, type TurnSource } from "@/lib/flipbook";
import { Narrator, rankVoices, speechSupported, type NarratorState } from "@/lib/narrator";
import { closePdf, extractPageText, openPdf, type PDFDocumentProxy } from "@/lib/pdf";
import { toast } from "@/lib/toast";
import Loading from "./Loading";

const VOICE_KEY = "reading-room:voice";
const RATE_KEY = "reading-room:rate";

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

export default function Reader({ bookId }: { bookId: string }) {
  const deskRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<FlipBook | null>(null);
  const narratorRef = useRef<Narrator | null>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [mode, setMode] = useState<"spread" | "single">("spread");
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [pageInput, setPageInput] = useState("1");

  const [narr, setNarr] = useState<{ state: NarratorState; status: string }>({ state: "idle", status: "" });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState<string>("");
  const [rate, setRate] = useState(1);
  const [speechOk, setSpeechOk] = useState(true);

  // ───── progress saving (debounced, flushed on leave) ─────
  const pendingSave = useRef<{ id: string; page: number } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flushSave = useCallback(() => {
    clearTimeout(saveTimer.current);
    const p = pendingSave.current;
    pendingSave.current = null;
    if (p) saveProgress(p.id, p.page).catch((e) => toast((e as Error).message));
  }, []);
  const queueSave = useCallback(
    (id: string, p: number) => {
      pendingSave.current = { id, page: p };
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flushSave, 700);
    },
    [flushSave],
  );

  // ───── open the book ─────
  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;

    (async () => {
      const b = await getBook(bookId);
      if (!b) throw new Error("This volume is not in your library.");
      if (cancelled) return;
      setBook(b);
      document.title = `${b.title} · The Reading Room`;

      const bytes = await downloadPdf(b);
      if (cancelled) return;
      doc = await openPdf(bytes);
      if (cancelled) {
        void closePdf(doc);
        return;
      }
      const pdf = doc;

      const onChange = (p: number, source: TurnSource) => {
        const fb = flipRef.current;
        if (!fb) return;
        setPage(p);
        setPageInput(String(p));
        setMode(fb.mode);
        setCanPrev(fb.canTurn(-1));
        setCanNext(fb.canTurn(1));
        queueSave(b.id, p);
        if (source === "user" || source === "jump") narratorRef.current?.onManualTurn();
      };

      const fb = new FlipBook(
        { desk: deskRef.current!, book: bookRef.current!, left: leftRef.current!, right: rightRef.current! },
        onChange,
      );
      flipRef.current = fb;
      setTotal(pdf.numPages);

      narratorRef.current = new Narrator(
        {
          pageCount: () => fb.numPages,
          firstVisiblePage: () => fb.page,
          isVisible: (n) => fb.isVisible(n),
          turnForward: async () => {
            await fb.whenIdle();
            return fb.flip(1, "narrator");
          },
          getText: (n) => extractPageText(pdf, n),
          markReading: (n) => fb.markReading(n),
        },
        () => {
          const n = narratorRef.current!;
          setNarr({ state: n.state, status: n.status });
        },
      );

      await fb.open(pdf, b.last_page);
      if (!cancelled) setReady(true);
    })().catch((e) => {
      if (!cancelled) setError((e as Error).message);
    });

    const onHide = () => flushSave();
    window.addEventListener("pagehide", onHide);

    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", onHide);
      narratorRef.current?.stop();
      narratorRef.current = null;
      flipRef.current?.destroy();
      flipRef.current = null;
      flushSave();
      void closePdf(doc);
    };
  }, [bookId, flushSave, queueSave]);

  // ───── voices ─────
  useEffect(() => {
    if (!speechSupported()) {
      setSpeechOk(false);
      return;
    }
    const savedRate = Number(readPref(RATE_KEY));
    if (savedRate >= 0.6 && savedRate <= 1.8) setRate(savedRate);

    const load = () => {
      const list = rankVoices(window.speechSynthesis.getVoices());
      if (!list.length) return;
      setVoices(list);
      setVoiceURI((current) => {
        if (current && list.some((v) => v.voiceURI === current)) return current;
        const saved = readPref(VOICE_KEY);
        return saved && list.some((v) => v.voiceURI === saved) ? saved : list[0].voiceURI;
      });
    };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  useEffect(() => {
    const n = narratorRef.current;
    if (n) {
      n.voiceURI = voiceURI || null;
      n.rate = rate;
    }
  }, [voiceURI, rate, ready]);

  // ───── page turning ─────
  const turn = useCallback((dir: 1 | -1) => {
    void flipRef.current?.flip(dir, "user");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        turn(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        turn(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turn]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    pointerStart.current = { x: e.clientX, y: e.clientY };
  }
  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start || !bookRef.current) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      turn(dx < 0 ? 1 : -1); // swipe
    } else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      const r = bookRef.current.getBoundingClientRect();
      turn(e.clientX < r.left + r.width / 2 ? -1 : 1); // tap a page
    }
  }

  function jump(e: FormEvent) {
    e.preventDefault();
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n)) void flipRef.current?.goTo(n, "jump");
    else setPageInput(String(page));
  }

  // ───── narrator controls ─────
  function togglePlay() {
    const n = narratorRef.current;
    if (!n) return;
    if (n.state === "playing") n.pause();
    else n.play();
  }

  const lastVisible = mode === "spread" ? Math.min(page + 1, total) : page;
  const progress = total ? Math.round((lastVisible / total) * 100) : 0;
  const pageLabel = mode === "spread" && page + 1 <= total ? `Pages ${page}–${page + 1}` : `Page ${page}`;

  return (
    <section className="reader" aria-label="Reader">
      <div className="reader-bar">
        <Link href="/" className="btn btn-ghost">
          <span aria-hidden="true">←</span> <span className="hide-sm">Return to the </span>Shelves
        </Link>
        <h2 className="reader-title">{book?.title ?? ""}</h2>
        <form className="page-jump" onSubmit={jump}>
          <label htmlFor="page-input" className="hide-sm">
            {pageLabel} ·
          </label>
          <span className="visually-hidden">Go to page</span>
          <input
            id="page-input"
            type="number"
            min={1}
            max={total || undefined}
            value={pageInput}
            inputMode="numeric"
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={jump}
            aria-label="Go to page"
          />
          <span>of {total || "–"}</span>
        </form>
      </div>
      <div className="reader-progress" aria-hidden="true">
        <div style={{ width: `${progress}%` }} />
      </div>

      <div className="desk" ref={deskRef}>
        <div className="book" ref={bookRef} onPointerDown={onPointerDown} onPointerUp={onPointerUp} hidden={!ready}>
          <div className="page left" ref={leftRef} />
          <div className="page right" ref={rightRef} />
          <div className="ribbon" aria-hidden="true" />
        </div>
        {ready && (
          <>
            <button type="button" className="turn prev" onClick={() => turn(-1)} disabled={!canPrev} aria-label="Previous page">
              ‹
            </button>
            <button type="button" className="turn next" onClick={() => turn(1)} disabled={!canNext} aria-label="Next page">
              ›
            </button>
          </>
        )}
        {!ready && !error && <Loading message="Fetching the volume from the stacks…" />}
        {error && (
          <div className="parchment-card notice">
            <h2>The volume could not be fetched</h2>
            <p>{error}</p>
            <Link href="/" className="btn btn-brass">
              Return to the Shelves
            </Link>
          </div>
        )}
      </div>

      <div className="narrator-bar">
        <div className="narr-buttons">
          <button type="button" className="btn btn-brass" onClick={togglePlay} disabled={!ready || !speechOk}>
            <span aria-hidden="true">{narr.state === "playing" ? "❚❚" : "▶"}</span>{" "}
            {narr.state === "playing" ? "Pause" : narr.state === "paused" ? "Resume" : "Read Aloud"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => narratorRef.current?.stop()}
            disabled={narr.state === "idle"}
            aria-label="Stop reading"
          >
            ■ <span className="hide-sm">Stop</span>
          </button>
        </div>
        <label className="narr-field">
          <span>Voice</span>
          <select
            value={voiceURI}
            disabled={!speechOk || !voices.length}
            onChange={(e) => {
              setVoiceURI(e.target.value);
              writePref(VOICE_KEY, e.target.value);
            }}
          >
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </label>
        <label className="narr-field">
          <span>
            Pace <output>{rate.toFixed(1)}×</output>
          </span>
          <input
            type="range"
            min={0.6}
            max={1.8}
            step={0.1}
            value={rate}
            disabled={!speechOk}
            onChange={(e) => {
              const r = Number(e.target.value);
              setRate(r);
              writePref(RATE_KEY, String(r));
            }}
          />
        </label>
        <p className="narr-status" aria-live="polite">
          {speechOk ? narr.status : "Your browser does not offer a narrator (speech synthesis)."}
        </p>
      </div>
    </section>
  );
}
