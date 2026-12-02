"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addBook, deleteBook, listBooks, renameBook, type Book } from "@/lib/books";
import { getSupabase } from "@/lib/supabase";
import { toast } from "@/lib/toast";
import BookCard, { progressOf, timeAgo } from "./BookCard";
import Loading from "./Loading";
import ParchmentDialog, { type DialogRequest } from "./ParchmentDialog";

export default function Library({ email }: { email: string }) {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const booksRef = useRef<Book[]>([]);
  booksRef.current = books ?? [];

  const refresh = useCallback(async () => {
    try {
      setBooks(await listBooks());
    } catch (e) {
      toast((e as Error).message);
      setBooks((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (!list.length) return;
      setUploading((u) => [...u, ...list.map((f) => f.name)]);
      let added = 0;
      for (const file of list) {
        try {
          const book = await addBook(file, booksRef.current);
          booksRef.current = [book, ...booksRef.current];
          setBooks((prev) => [book, ...(prev ?? [])]);
          added++;
        } catch (e) {
          toast((e as Error).message);
        } finally {
          setUploading((u) => {
            const i = u.indexOf(file.name);
            return i === -1 ? u : [...u.slice(0, i), ...u.slice(i + 1)];
          });
        }
      }
      if (added) toast(added === 1 ? "The volume has been shelved." : `${added} volumes have been shelved.`);
    },
    [],
  );

  // Drag & drop anywhere on the page
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer?.files) void addFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [addFiles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!books) return [];
    if (!q) return books;
    return books.filter((b) => `${b.title} ${b.author ?? ""} ${b.file_name}`.toLowerCase().includes(q));
  }, [books, query]);

  const lastRead = books?.find((b) => b.last_read_at);

  function askRename(book: Book) {
    setDialog({
      title: "Re-letter the spine",
      confirmLabel: "Rename",
      input: { label: "Title", initial: book.title },
      onConfirm: async (title) => {
        try {
          await renameBook(book.id, title);
          setBooks((prev) => prev?.map((b) => (b.id === book.id ? { ...b, title } : b)) ?? prev);
        } catch (e) {
          toast((e as Error).message);
        }
      },
    });
  }

  function askDelete(book: Book) {
    setDialog({
      title: "Withdraw this volume?",
      body: `“${book.title}” and your place in it will be removed from the library. This cannot be undone.`,
      confirmLabel: "Withdraw",
      danger: true,
      onConfirm: async () => {
        try {
          await deleteBook(book);
          setBooks((prev) => prev?.filter((b) => b.id !== book.id) ?? prev);
          toast("The volume has been withdrawn.");
        } catch (e) {
          toast((e as Error).message);
        }
      },
    });
  }

  const openPicker = () => fileInput.current?.click();

  return (
    <section className="library" aria-label="Your library">
      <div className="library-toolbar">
        <label className="search">
          <span className="visually-hidden">Search the catalogue</span>
          <input
            type="search"
            placeholder="Search the catalogue…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </label>
        <button type="button" className="btn btn-brass" onClick={openPicker}>
          <span aria-hidden="true">✚</span> Add a Volume
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="reader-ticket">
          <span title={email}>{email}</span>
          <button type="button" className="link-btn" onClick={() => getSupabase().auth.signOut()}>
            Sign out
          </button>
        </div>
      </div>

      {lastRead && !query && (
        <div className="resume-banner">
          <div className="resume-text">
            <span className="resume-kicker">Where you left off</span>
            <strong>{lastRead.title}</strong>
            <span>
              Page {lastRead.last_page} of {lastRead.page_count} · {progressOf(lastRead)}% · {timeAgo(lastRead.last_read_at)}
            </span>
          </div>
          <Link href={`/read/${lastRead.id}`} className="btn btn-brass">
            Resume Reading <span aria-hidden="true">→</span>
          </Link>
        </div>
      )}

      {books === null ? (
        <Loading message="Consulting the card catalogue…" />
      ) : (
        <>
          <div className="shelf" role="list">
            {uploading.map((name, i) => (
              <article key={`up-${name}-${i}`} className="volume pending" role="listitem" aria-busy="true">
                <div className="cover leather-hunter">
                  <span className="cover-frame">
                    <span className="cover-fallback spin" aria-hidden="true">❦</span>
                  </span>
                  <span className="cover-title">Binding…</span>
                </div>
                <div className="plate">
                  <h3>{name}</h3>
                  <p className="meta muted">The binder is at work</p>
                </div>
              </article>
            ))}
            {filtered.map((book, i) => (
              <BookCard
                key={book.id}
                book={book}
                index={i}
                onRename={() => askRename(book)}
                onDelete={() => askDelete(book)}
              />
            ))}
          </div>

          {books.length === 0 && uploading.length === 0 && (
            <div className="empty-state">
              <div className="empty-ornament" aria-hidden="true">❧</div>
              <h3>The shelves stand empty</h3>
              <p>Add a PDF to begin your collection, or drop one anywhere on this page.</p>
              <button type="button" className="btn btn-brass" onClick={openPicker}>
                Add your first volume
              </button>
            </div>
          )}
          {books.length > 0 && filtered.length === 0 && (
            <p className="no-results">No volume in the catalogue answers to that name.</p>
          )}
        </>
      )}

      {dragging && (
        <div className="drop-overlay">
          <div>
            <span aria-hidden="true">❦</span>
            <p>Release to shelve this volume</p>
          </div>
        </div>
      )}

      <ParchmentDialog request={dialog} onClose={() => setDialog(null)} />
    </section>
  );
}
