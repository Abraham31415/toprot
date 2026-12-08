// Server only. OCR for scanned pages: each page is drawn as an image from the stored PDF and read with Tesseract (English), on the server.
// The text is what Tesseract read from the page image, so it can contain misread characters; passages from it are marked as OCR and
// the reader and AI answers say so.

import path from "node:path";
import { cleanPageText } from "./chunk";

/** A page with fewer non-space characters than this in its text layer is treated as an image and queued for OCR. */
export const OCR_MIN_CHARS = 40;
/** OCR covers at most this many pages of one PDF (a 150-page scan takes several minutes). */
export const MAX_OCR_PAGES = 150;
/** Longest side of the page image in pixels: about 250 to 300 dpi for an A4 or Letter page. */
const MAX_IMAGE_SIDE = 3000;
const MAX_SCALE = 4;

export function ocrEnabled(): boolean {
  return process.env.PDF_OCR_DISABLED !== "1";
}

/** PDF pages (1-based) whose text layer is empty or nearly so, up to the OCR page limit. */
export function pagesNeedingOcr(pages: string[]): number[] {
  const out: number[] = [];
  pages.forEach((text, i) => {
    if (out.length < MAX_OCR_PAGES && text.replace(/\s+/g, "").length < OCR_MIN_CHARS) out.push(i + 1);
  });
  return out;
}

/** Tidies OCR output: drops lines that are only stray marks (specks read as punctuation) and keeps the paragraph breaks. */
export function cleanOcrText(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n").filter((l) => !l.trim() || /[A-Za-z0-9]/.test(l));
  return cleanPageText(lines.join("\n"));
}

type Recognizer = { read: (page: number) => Promise<{ text: string; confidence: number }>; close: () => Promise<void> };

/** Opens the PDF and a Tesseract worker. Call close() when done, also on error. */
export async function openRecognizer(bytes: Uint8Array): Promise<Recognizer> {
  const [{ getDocumentProxy, renderPageAsImage }, { createWorker, OEM }] = await Promise.all([import("unpdf"), import("tesseract.js")]);
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      // The English model ships with the app (traced into the function), so OCR never depends on a download at run time.
      langPath: path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int"),
      gzip: true,
      cacheMethod: "none",
    });
  } catch (e) {
    await pdf.loadingTask.destroy().catch(() => {});
    throw e;
  }
  const w = worker;
  return {
    async read(page: number) {
      const p = await pdf.getPage(page);
      const vp = p.getViewport({ scale: 1 });
      const scale = Math.min(MAX_SCALE, MAX_IMAGE_SIDE / Math.max(vp.width, vp.height, 1));
      const png = await renderPageAsImage(pdf, page, { canvasImport: () => import("@napi-rs/canvas"), scale });
      const { data } = await w.recognize(Buffer.from(png as Uint8Array));
      return { text: cleanOcrText(data.text ?? ""), confidence: data.confidence ?? 0 };
    },
    async close() {
      await w.terminate().catch(() => {});
      await pdf.loadingTask.destroy().catch(() => {});
    },
  };
}
