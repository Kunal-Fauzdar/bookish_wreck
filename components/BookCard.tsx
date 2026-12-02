"use client";

import Link from "next/link";
import type { Book } from "@/lib/books";

const LEATHERS = ["oxblood", "hunter", "navy", "tan"] as const;

export function timeAgo(iso: string | null): string {
  if (!iso) return "Not yet opened";
  const ts = new Date(iso).getTime();
  const mins = (Date.now() - ts) / 60000;
  if (mins < 1) return "Opened just now";
  if (mins < 60) return `Opened ${Math.floor(mins)} min ago`;
  const hours = mins / 60;
  if (hours < 24) return `Opened ${Math.floor(hours)} hour${hours >= 2 ? "s" : ""} ago`;
  const days = hours / 24;
  if (days < 7) return `Opened ${Math.floor(days)} day${days >= 2 ? "s" : ""} ago`;
  return `Opened ${new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`;
}

export function progressOf(book: Book): number {
  if (!book.last_read_at) return 0;
  return Math.min(100, Math.round((book.last_page / book.page_count) * 100));
}

export default function BookCard({
  book,
  index,
  onRename,
  onDelete,
}: {
  book: Book;
  index: number;
  onRename: () => void;
  onDelete: () => void;
}) {
  const leather = LEATHERS[index % LEATHERS.length];
  const pct = progressOf(book);
  const started = Boolean(book.last_read_at);

  return (
    <article className="volume" role="listitem">
      <Link href={`/read/${book.id}`} className={`cover leather-${leather}`} aria-label={`Open ${book.title}`}>
        <span className="cover-frame">
          {book.cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={book.cover} alt="" loading="lazy" />
          ) : (
            <span className="cover-fallback" aria-hidden="true">❦</span>
          )}
        </span>
        <span className="cover-title">{book.title}</span>
        {started && <span className="cover-ribbon" aria-hidden="true" />}
      </Link>
      <div className="plate">
        <h3 title={book.title}>{book.title}</h3>
        {book.author && <p className="author">{book.author}</p>}
        <div className="progress" aria-label={`${pct}% read`}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <p className="meta">
          {started ? `Page ${book.last_page} of ${book.page_count}` : `${book.page_count} pages`} · {pct}%
        </p>
        <p className="meta muted">{timeAgo(book.last_read_at)}</p>
        <div className="plate-actions">
          <Link href={`/read/${book.id}`} className="btn btn-brass btn-sm">
            {started ? "Continue" : "Begin"}
          </Link>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRename}>
            Rename
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDelete} aria-label={`Remove ${book.title}`}>
            Remove
          </button>
        </div>
      </div>
    </article>
  );
}
