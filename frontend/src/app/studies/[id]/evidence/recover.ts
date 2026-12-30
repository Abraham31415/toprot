import { pause } from "@/lib/ai/pacing";
import { allAnswered, type CellSuggestion, type FillSource } from "@/lib/evidence/fill";
import type { Column } from "@/lib/evidence/model";
import { loadSuggestions } from "./actions";

/**
 * After the connection drops during a request, looks for its answer on file. The server carries on without the page and keeps what it
 * finds, so this checks every few seconds for up to about two minutes. Null when the answer never arrives.
 */
export async function recoverAnswer(
  studyId: string, asked: { rowId: string; columns: Column[] }[], source: FillSource,
  opts: { stop: { current: boolean }; tries?: number; waitMs?: number },
): Promise<CellSuggestion[] | null> {
  const ids = asked.map((r) => r.rowId);
  for (let i = 0; i < (opts.tries ?? 24) && !opts.stop.current; i++) {
    const r = await loadSuggestions(studyId, ids).catch(() => null);
    if (r?.ok && allAnswered(asked, r.suggestions, source)) return r.suggestions;
    await pause(opts.waitMs ?? 5000, opts.stop);
  }
  return null;
}
