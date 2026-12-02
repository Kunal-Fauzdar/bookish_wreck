import type * as PdfJs from "pdfjs-dist";

export type PDFDocumentProxy = PdfJs.PDFDocumentProxy;

let pdfjsPromise: Promise<typeof PdfJs> | null = null;

/** Lazily loads pdf.js in the browser only. The worker is copied to /public on install. */
export function loadPdfJs(): Promise<typeof PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsPromise;
}

/** Opens a PDF from bytes. pdf.js may transfer the buffer to its worker, so pass a copy if you still need it. */
export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  return pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
}

/** Renders page one to a small JPEG data URL for the shelf. */
export async function renderCover(doc: PDFDocumentProxy, width = 280): Promise<string> {
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas.toDataURL("image/jpeg", 0.78);
}

export async function readMetadata(doc: PDFDocumentProxy): Promise<{ title?: string; author?: string }> {
  try {
    const { info } = await doc.getMetadata();
    const rec = (info ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    return { title: str(rec.Title), author: str(rec.Author) };
  } catch {
    return {};
  }
}

/** Extracts the readable text of a page, joining hyphenated line breaks. */
export async function extractPageText(doc: PDFDocumentProxy, pageNumber: number): Promise<string> {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  let text = "";
  for (const item of content.items) {
    if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
  }
  return text
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2") // re-join hyphenated words
    .replace(/\s+/g, " ")
    .trim();
}

/** Releases a document and its worker resources (pdf.js v6 tears down via the loading task). */
export async function closePdf(doc: PDFDocumentProxy | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    await doc.loadingTask.destroy();
  } catch {
    /* already destroyed */
  }
}
