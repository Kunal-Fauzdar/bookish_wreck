// Copies the pdf.js worker into /public so it is served same-origin
// (works identically on `next dev`, `next build` and Vercel).
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
let src;
try {
  src = join(dirname(require.resolve("pdfjs-dist/package.json")), "build", "pdf.worker.min.mjs");
} catch {
  process.exit(0); // pdfjs-dist not installed yet
}
if (!existsSync(src)) process.exit(0);
mkdirSync("public", { recursive: true });
copyFileSync(src, join("public", "pdf.worker.min.mjs"));
console.log("Copied pdf.js worker to public/pdf.worker.min.mjs");
