"use client";

import type { OcrResponse } from "@/app/api/library/ocr/route";

export type OcrOutcome = { ok: true; status: "ready" | "no_text" } | { ok: false; error: string; busy?: boolean };

/** Asks the server to OCR the PDF's scanned pages, a batch per request, until none are left. Reports the pages still to read. */
export async function runOcr(id: string, onProgress: (remaining: number) => void): Promise<OcrOutcome> {
  let stalled = 0;
  for (let i = 0; i < 400; i++) {
    let r: OcrResponse;
    try {
      const res = await fetch("/api/library/ocr", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      r = (await res.json().catch(() => ({ error: res.status === 504 ? "OCR took too long on one page. Open the PDF later to continue." : "OCR stopped. Open the PDF later to continue." }))) as OcrResponse;
    } catch {
      return { ok: false, error: "OCR stopped (connection lost). Open the PDF later to continue." };
    }
    if ("error" in r) return { ok: false, error: r.error };
    if (r.busy) return { ok: false, busy: true, error: "OCR for this PDF is already running in another tab or window." };
    onProgress(r.remaining);
    if (r.remaining === 0) return { ok: true, status: r.status };
    stalled = r.done === 0 ? stalled + 1 : 0;
    if (stalled >= 3) return { ok: false, error: "OCR is not making progress. Open the PDF later to continue." };
  }
  return { ok: false, error: "OCR stopped. Open the PDF later to continue." };
}
