import { normalizeDoi } from "@/lib/refs/model";

/** One paper saved to a project, and whether a PDF of it is already in the user's library. */
export type PdfCandidate = { doi?: string | null; referenceId: string | null; inLibrary: boolean; /** The project the reference is in, so the PDF is filed there. */ studyId?: string | null };

export type PdfOutcome = { ok: true; id: string } | { ok: false; error: string; duplicateOf?: string; limit?: true; noCopy?: true };

export type PdfSaveSummary = {
  saved: number;
  /** Already in the library, before or found during the save. */
  inLibrary: number;
  /** No DOI, or no free PDF found. */
  noFreeCopy: number;
  /** Could not be downloaded, including those that took too long. */
  failed: number;
  /** Left untried because the library filled up or the run was stopped. */
  notTried: number;
  /** The library's own message when it filled up. */
  limit: string | null;
  /** DOI to the id of each PDF saved or found, so the page can show "PDF in your library". */
  ids: Record<string, string>;
};

export type PdfQueueState = { summary: PdfSaveSummary; done: number; total: number; running: boolean; stopped: boolean };

/** How long one paper may take, start to finish, before it is skipped. The server gives up on its own a little before this. */
export const PDF_ITEM_TIMEOUT_MS = 70_000;
/** Papers looked up at the same time. */
export const PDF_CONCURRENCY = 2;

const emptySummary = (): PdfSaveSummary => ({ saved: 0, inLibrary: 0, noFreeCopy: 0, failed: 0, notTried: 0, limit: null, ids: {} });

class TimedOut extends Error {}
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new TimedOut()), ms); })]).finally(() => clearTimeout(timer));
}

/**
 * Saves free PDFs of papers in the background, a couple at a time, through the same server step as "Save PDF to library".
 * More papers can be added while it runs (a second Save). Papers already in the library, or without a DOI, are not looked up.
 * A paper that takes too long is skipped, so one slow site cannot hold up the rest. When the library is full, or the run is
 * stopped, the rest are left untried and counted.
 */
export function createPdfQueue(
  save: (doi: string, referenceId: string | null, studyId: string | null) => Promise<PdfOutcome>,
  onChange: (s: PdfQueueState) => void,
  opts: { concurrency?: number; timeoutMs?: number } = {},
) {
  const concurrency = opts.concurrency ?? PDF_CONCURRENCY;
  const timeoutMs = opts.timeoutMs ?? PDF_ITEM_TIMEOUT_MS;
  const summary = emptySummary();
  const seen = new Set<string>();
  const todo: { doi: string; referenceId: string | null; studyId: string | null }[] = [];
  let total = 0, done = 0, active = 0, stopped = false;
  let idle: Promise<void> = Promise.resolve();
  let markIdle: (() => void) | null = null;

  const state = (): PdfQueueState => ({ summary: { ...summary, ids: { ...summary.ids } }, done, total, running: active > 0 || (!stopped && !summary.limit && todo.length > 0), stopped });
  const emit = () => onChange(state());
  const finishIfIdle = () => { if (active === 0 && (todo.length === 0 || stopped || summary.limit)) { markIdle?.(); markIdle = null; } };

  const skipRest = () => { summary.notTried += todo.length; done += todo.length; todo.length = 0; };

  async function worker() {
    while (todo.length && !stopped && !summary.limit) {
      const t = todo.shift()!;
      active++;
      emit();
      let r: PdfOutcome | null = null;
      try { r = await withTimeout(save(t.doi, t.referenceId, t.studyId), timeoutMs); } catch { r = null; }
      active--;
      done++;
      if (!r) summary.failed++;
      else if (r.ok) { summary.saved++; summary.ids[t.doi] = r.id; }
      else if (r.duplicateOf) { summary.inLibrary++; summary.ids[t.doi] = r.duplicateOf; }
      else if (r.limit) { summary.limit = r.error; summary.notTried++; skipRest(); }
      else if (r.noCopy) summary.noFreeCopy++;
      else summary.failed++;
      if (stopped) skipRest();
      emit();
    }
    finishIfIdle();
  }

  return {
    /** Adds papers and starts downloading. Resolves when every paper added so far has been dealt with. */
    add(items: PdfCandidate[]): Promise<void> {
      if (stopped || summary.limit) return idle;
      for (const it of items) {
        const doi = normalizeDoi(it.doi ?? undefined);
        if (!doi) { summary.noFreeCopy++; total++; done++; continue; }
        if (seen.has(doi)) continue;
        seen.add(doi);
        total++;
        if (it.inLibrary) { summary.inLibrary++; done++; continue; }
        todo.push({ doi, referenceId: it.referenceId, studyId: it.studyId ?? null });
      }
      if (!markIdle) idle = new Promise<void>((resolve) => { markIdle = resolve; });
      const start = Math.min(concurrency - active, todo.length);
      for (let i = 0; i < start; i++) void worker();
      emit();
      finishIfIdle();
      return idle;
    },
    /** Stops after the papers being downloaded now; the rest are counted as not tried. */
    stop() { stopped = true; skipRest(); emit(); finishIfIdle(); },
    get running() { return state().running; },
  };
}

/** Saves free PDFs of these papers and resolves with the totals (the queue, used once). */
export async function saveFreePdfs(items: PdfCandidate[], save: (doi: string, referenceId: string | null, studyId: string | null) => Promise<PdfOutcome>, onProgress?: (done: number, total: number) => void, opts: { concurrency?: number; timeoutMs?: number } = {}): Promise<PdfSaveSummary> {
  let last: PdfQueueState | null = null;
  const q = createPdfQueue(save, (s) => { last = s; onProgress?.(s.done, s.total); }, opts);
  await q.add(items);
  return (last as PdfQueueState | null)?.summary ?? emptySummary();
}

/** One sentence on the PDFs, for the line under Save. */
export function pdfSummaryText(s: PdfSaveSummary, stopped = false): string {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const parts = [
    `${n(s.saved, "free PDF")} saved to your library`,
    s.inLibrary ? `${s.inLibrary} already there` : "",
    s.noFreeCopy ? `${s.noFreeCopy} had no free PDF` : "",
    s.failed ? `${s.failed} could not be downloaded` : "",
    s.notTried ? `${s.notTried} not tried because ${s.limit ? "your library is full" : stopped ? "you stopped" : "the run ended"}` : "",
  ].filter(Boolean);
  return `${parts.join(", ")}.${s.limit ? ` ${s.limit}` : ""}`;
}
