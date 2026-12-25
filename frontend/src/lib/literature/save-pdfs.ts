import { normalizeDoi } from "@/lib/refs/model";

/** One paper saved to a project, and whether a PDF of it is already in the user's library. */
export type PdfCandidate = { doi?: string | null; referenceId: string | null; inLibrary: boolean };

export type PdfOutcome = { ok: true; id: string } | { ok: false; error: string; duplicateOf?: string; limit?: true; noCopy?: true };

export type PdfSaveSummary = {
  saved: number;
  /** Already in the library, before or found during the save. */
  inLibrary: number;
  /** No DOI, or no free PDF found. */
  noFreeCopy: number;
  failed: number;
  /** Left untried because the library filled up. */
  notTried: number;
  /** The library's own message when it filled up. */
  limit: string | null;
  /** DOI to the id of each PDF saved or found, so the page can show "PDF in your library". */
  ids: Record<string, string>;
};

/**
 * Saves free PDFs of the papers, one at a time, through the same server step as "Save PDF to library". Papers with a PDF in
 * the library already, or without a DOI, are not looked up. When the library is full the rest are left untried and counted.
 */
export async function saveFreePdfs(items: PdfCandidate[], save: (doi: string, referenceId: string | null) => Promise<PdfOutcome>, onProgress?: (done: number, total: number) => void): Promise<PdfSaveSummary> {
  const out: PdfSaveSummary = { saved: 0, inLibrary: 0, noFreeCopy: 0, failed: 0, notTried: 0, limit: null, ids: {} };
  const todo: { doi: string; referenceId: string | null }[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const doi = normalizeDoi(it.doi ?? undefined);
    if (!doi) { out.noFreeCopy++; continue; }
    if (seen.has(doi)) continue;
    seen.add(doi);
    if (it.inLibrary) { out.inLibrary++; continue; }
    todo.push({ doi, referenceId: it.referenceId });
  }
  for (const [i, t] of todo.entries()) {
    if (out.limit) { out.notTried++; continue; }
    onProgress?.(i + 1, todo.length);
    let r: PdfOutcome;
    try { r = await save(t.doi, t.referenceId); } catch { out.failed++; continue; }
    if (r.ok) { out.saved++; out.ids[t.doi] = r.id; }
    else if (r.duplicateOf) { out.inLibrary++; out.ids[t.doi] = r.duplicateOf; }
    else if (r.limit) { out.limit = r.error; out.notTried++; }
    else if (r.noCopy) out.noFreeCopy++;
    else out.failed++;
  }
  return out;
}

/** One sentence on the PDFs, for the line under Save. */
export function pdfSummaryText(s: PdfSaveSummary): string {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const parts = [
    `${n(s.saved, "free PDF")} saved to your library`,
    s.inLibrary ? `${s.inLibrary} already there` : "",
    s.noFreeCopy ? `${s.noFreeCopy} had no free PDF` : "",
    s.failed ? `${s.failed} could not be downloaded` : "",
    s.notTried ? `${s.notTried} not tried because your library is full` : "",
  ].filter(Boolean);
  return `${parts.join(", ")}.${s.limit ? ` ${s.limit}` : ""}`;
}
