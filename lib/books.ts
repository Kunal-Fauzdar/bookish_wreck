import { getSupabase } from "./supabase";
import { closePdf, openPdf, readMetadata, renderCover } from "./pdf";

export type Book = {
  id: string;
  user_id: string;
  title: string;
  author: string | null;
  file_name: string;
  file_size: number;
  storage_path: string;
  cover: string | null;
  page_count: number;
  last_page: number;
  last_read_at: string | null;
  created_at: string;
};

const BUCKET = "books";
const PDF_CACHE = "reading-room-pdfs-v1";
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // matches the bucket limit in the migration

function fail(context: string, error: { message: string } | null): never {
  throw new Error(`${context}: ${error?.message ?? "unknown error"}`);
}

export async function listBooks(): Promise<Book[]> {
  const { data, error } = await getSupabase()
    .from("books")
    .select("*")
    .order("last_read_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) fail("Could not fetch the catalogue", error);
  return data as Book[];
}

export async function getBook(id: string): Promise<Book | null> {
  const { data, error } = await getSupabase().from("books").select("*").eq("id", id).maybeSingle();
  if (error) fail("Could not fetch the volume", error);
  return data as Book | null;
}

/** Turns "my_great-book.pdf" or junk PDF metadata into a presentable title. */
function tidyTitle(metaTitle: string | undefined, fileName: string): string {
  const junk = /microsoft word|untitled|^document\d*$|\.(docx?|pdf|indd|tex)$/i;
  if (metaTitle && metaTitle.length > 2 && !junk.test(metaTitle)) return metaTitle;
  return (
    fileName
      .replace(/\.pdf$/i, "")
      .replace(/[_]+/g, " ")
      .replace(/\s*-\s*/g, " – ")
      .replace(/\s+/g, " ")
      .trim() || "Untitled Volume"
  );
}

export async function addBook(file: File, existing: Book[]): Promise<Book> {
  if (!(file.type === "application/pdf" || /\.pdf$/i.test(file.name))) {
    throw new Error(`“${file.name}” is not a PDF.`);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`“${file.name}” exceeds the 50 MB limit.`);
  }
  if (existing.some((b) => b.file_name === file.name && b.file_size === file.size)) {
    throw new Error(`“${file.name}” is already on your shelves.`);
  }

  const sb = getSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) throw new Error("Please sign in first.");

  const bytes = await file.arrayBuffer();
  let doc;
  try {
    doc = await openPdf(bytes.slice(0));
  } catch (e) {
    const name = (e as { name?: string }).name;
    throw new Error(
      name === "PasswordException"
        ? `“${file.name}” is password-protected.`
        : `“${file.name}” could not be read as a PDF.`,
    );
  }

  let cover: string | null = null;
  let meta: { title?: string; author?: string } = {};
  const pageCount = doc.numPages;
  try {
    meta = await readMetadata(doc);
    cover = await renderCover(doc);
  } catch {
    /* a missing cover is not fatal */
  } finally {
    await closePdf(doc);
  }

  const id = crypto.randomUUID();
  const path = `${auth.user.id}/${id}.pdf`;

  const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: "application/pdf", upsert: false });
  if (up.error) {
    if (/bucket not found/i.test(up.error.message)) {
      throw new Error(
        "Upload failed: the \"books\" storage bucket does not exist in your Supabase project. Run supabase/migrations/0001_reading_room.sql in the Supabase SQL Editor.",
      );
    }
    fail("Upload failed", up.error);
  }

  const { data, error } = await sb
    .from("books")
    .insert({
      id,
      user_id: auth.user.id,
      title: tidyTitle(meta.title, file.name),
      author: meta.author ?? null,
      file_name: file.name,
      file_size: file.size,
      storage_path: path,
      cover,
      page_count: pageCount,
      last_page: 1,
    })
    .select()
    .single();

  if (error) {
    await sb.storage.from(BUCKET).remove([path]); // don't leave orphans behind
    fail("Could not catalogue the volume", error);
  }

  await cachePdf(id, new Blob([bytes], { type: "application/pdf" }));
  return data as Book;
}

export async function saveProgress(id: string, page: number): Promise<void> {
  const { error } = await getSupabase()
    .from("books")
    .update({ last_page: page, last_read_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail("Could not save your place", error);
}

export async function renameBook(id: string, title: string): Promise<void> {
  const { error } = await getSupabase().from("books").update({ title }).eq("id", id);
  if (error) fail("Could not rename", error);
}

export async function deleteBook(book: Book): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from("books").delete().eq("id", book.id);
  if (error) fail("Could not remove the volume", error);
  await sb.storage.from(BUCKET).remove([book.storage_path]);
  await uncachePdf(book.id);
}

/** Fetches the PDF bytes, using a local Cache Storage copy when available. */
export async function downloadPdf(book: Book): Promise<ArrayBuffer> {
  const cached = await readCachedPdf(book.id);
  if (cached) return cached;
  const { data, error } = await getSupabase().storage.from(BUCKET).download(book.storage_path);
  if (error || !data) fail("Could not fetch the PDF", error);
  await cachePdf(book.id, data);
  return data.arrayBuffer();
}

// ───── local PDF cache (avoids re-downloading large files on every open) ─────
const cacheKey = (id: string) => `/__reading-room/pdf/${id}`;

async function openCache(): Promise<Cache | null> {
  try {
    return "caches" in window ? await caches.open(PDF_CACHE) : null;
  } catch {
    return null;
  }
}
async function readCachedPdf(id: string): Promise<ArrayBuffer | null> {
  try {
    const res = await (await openCache())?.match(cacheKey(id));
    return res ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}
async function cachePdf(id: string, blob: Blob): Promise<void> {
  try {
    await (await openCache())?.put(cacheKey(id), new Response(blob));
  } catch {
    /* quota or private mode — fine to skip */
  }
}
async function uncachePdf(id: string): Promise<void> {
  try {
    await (await openCache())?.delete(cacheKey(id));
  } catch {
    /* ignore */
  }
}
