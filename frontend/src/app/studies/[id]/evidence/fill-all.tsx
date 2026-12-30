"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AiButton, AiError } from "@/components/ai";
import { retryWhenBusy } from "@/lib/ai/pacing";
import { abstractBatches, estimateCredits, neededColumns, type CellSuggestion, type FillSource } from "@/lib/evidence/fill";
import type { Column, EvidenceRowData } from "@/lib/evidence/model";
import { fillMissingAbstracts } from "../writing/actions";
import { loadSuggestions } from "./actions";
import { recoverAnswer } from "./recover";
import { fillRowFromPdf, fillRowsFromAbstracts, type FillResponse } from "./ai-actions";

const WAIT_MS = 15_000, RETRIES = 8;
type Run = { active: boolean; done: number; total: number; credits: number; skipped: number; waiting?: boolean; recovering?: boolean; recovered?: boolean };

/** Reads every row that still has empty cells, from abstracts or PDFs, after showing roughly what it will cost. Stays mounted while hidden, so a run carries on. */
export function FillAll({ shown, studyId, rows: every, ticked, columns, suggestions, hasAbstract, hasPdf, beforeRun, onSuggestions }: {
  shown: boolean; studyId: string; rows: EvidenceRowData[]; ticked: Set<string>; columns: Column[]; suggestions: CellSuggestion[]; hasAbstract: Set<string>; hasPdf: Set<string>;
  beforeRun: () => Promise<void>; onSuggestions: (s: CellSuggestion[]) => void;
}) {
  const router = useRouter();
  const [source, setSource] = useState<FillSource>("abstract");
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<{ busy: boolean; text?: string }>({ busy: false });
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const running = !!run?.active;
  const chosen = every.filter((r) => ticked.has(r.id));
  const rows = chosen.length ? chosen : every;

  const plan = (from: FillSource) => rows.filter((r) => (from === "abstract" ? hasAbstract : hasPdf).has(r.referenceId))
    .map((r) => ({ id: r.id, asked: neededColumns(r.cells, columns, suggestions.filter((s) => s.rowId === r.id), from) })).map((r) => ({ ...r, columns: r.asked.length })).filter((r) => r.columns > 0);
  const plans = { abstract: plan("abstract"), pdf: plan("pdf") };
  const noAbstract = rows.filter((r) => !hasAbstract.has(r.referenceId)).length;
  const todo = plans[source];

  async function start() {
    stop.current = false; setError(null);
    const batches = source === "abstract" ? abstractBatches(todo) : todo.map((r) => [r]);
    let done = 0, credits = 0, skipped = 0, recovered = false;
    const show = (more: Partial<Run> = {}) => setRun({ active: true, done, total: todo.length, credits, skipped, recovered, ...more });
    show();
    await beforeRun();
    for (const batch of batches) {
      if (stop.current) break;
      const key = crypto.randomUUID(), ids = batch.map((r) => r.id);
      let r: FillResponse;
      try {
        r = await retryWhenBusy(() => (source === "abstract" ? fillRowsFromAbstracts(studyId, ids, key) : fillRowFromPdf(studyId, ids[0], key)), { waitMs: WAIT_MS, retries: RETRIES, stop, onWait: (waiting) => show({ waiting }) });
      } catch {
        // The answer was lost on the way, but the server usually finishes and keeps it: wait for it instead of paying again.
        show({ recovering: true });
        const found = await recoverAnswer(studyId, batch.map((x) => ({ rowId: x.id, columns: x.asked })), source, { stop });
        if (!found) { if (!stop.current) setError("The connection was lost. Everything read so far is kept. Start again to carry on."); break; }
        recovered = true; onSuggestions(found); done += batch.length; show();
        continue;
      }
      // A result that arrives after Stop has been paid for, so it is still shown.
      if (r.ok) { credits += r.credits; onSuggestions(r.suggestions); }
      else if (r.skip) {
        // Already answered on file, by an earlier run whose answer this page never got: show those instead.
        const kept = await loadSuggestions(studyId, ids).catch(() => null);
        const list = kept?.ok ? kept.suggestions : [];
        onSuggestions(list);
        skipped += ids.filter((x) => !list.some((s) => s.rowId === x)).length;
      }
      else if (stop.current) break;
      else { setError(r.error); break; }
      done += batch.length;
      show();
    }
    show({ active: false });
  }

  async function lookUp() {
    setLookup({ busy: true });
    let filled = 0; const tried: string[] = [];
    for (let i = 0; i < 100; i++) {
      const r = await fillMissingAbstracts(studyId, tried).catch(() => ({ error: "The sources could not be reached. Try again." }) as Awaited<ReturnType<typeof fillMissingAbstracts>>);
      if (r.error) { setLookup({ busy: false, text: r.error }); router.refresh(); return; }
      filled += r.filled ?? 0; tried.push(...(r.notFound ?? []));
      if (!r.remaining || !r.checked) break;
    }
    setLookup({ busy: false, text: filled ? `${filled} found.` : "None found." });
    router.refresh();
  }

  if (!shown && !running) return null;
  const option = (id: FillSource, title: string, missing: string) => {
    const n = plans[id].length;
    return (
      <label className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${source === id ? "border-cobalt bg-soft/40" : "border-line"}`}>
        <input type="radio" name="ev-source" className="mt-1" checked={source === id} disabled={running} onChange={() => setSource(id)} />
        <span><span className="font-medium text-navy">{title}</span>
          <span className="block text-xs text-navy/70">{n ? `${n} ${n === 1 ? "study" : "studies"}, about ${estimateCredits(id, plans[id]).toLocaleString("en-GB")} credits` : missing}</span></span>
      </label>
    );
  };
  return (
    <div className="mt-3 rounded-md border border-line bg-white p-4">
      {running && run ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-navy">
          <span role="status">{run.recovering ? "Connection dropped. Getting the answer again. " : run.waiting ? "Waiting for the next minute's requests. " : ""}Read {run.done} of {run.total}</span>
          <progress max={run.total} value={run.done} className="h-2 w-40 accent-cobalt" aria-label="Studies read" />
          <button type="button" onClick={() => { stop.current = true; }} className="min-h-8 rounded-md border border-navy/25 bg-white px-3 text-xs font-medium hover:border-cobalt hover:text-cobalt">Stop</button>
        </div>
      ) : (
        <>
          <fieldset className="grid gap-2 md:max-w-2xl md:grid-cols-2">
            <legend className="mb-2 text-sm font-medium text-navy">Fill the empty cells from</legend>
            {option("abstract", "Abstracts", noAbstract === rows.length ? "No study has a saved abstract" : "Nothing left to read")}
            {option("pdf", "PDFs", hasPdf.size ? "Nothing left to read" : "No study has a PDF filed against it")}
          </fieldset>
          {source === "abstract" && noAbstract > 0 && (
            <p className="mt-2 text-xs text-navy/70">{noAbstract} {noAbstract === 1 ? "study has" : "studies have"} no abstract.{" "}
              <button type="button" disabled={lookup.busy} onClick={() => void lookUp()} className="text-cobalt underline disabled:opacity-50">{lookup.busy ? "Looking them up..." : "Look them up"}</button>{lookup.text ? ` ${lookup.text}` : ""}</p>
          )}
          <p className="mt-2 text-xs text-navy/70">{chosen.length ? `${chosen.length} ticked` : "All studies. Tick some in the table to fill only those."}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <AiButton label={todo.length ? `Fill ${todo.length} ${todo.length === 1 ? "study" : "studies"}` : "Fill"} tone="primary" size="md" disabled={!todo.length} onClick={() => void start()} />
            {run && <span role="status" className="text-xs text-navy/70">Read {run.done - run.skipped} {run.done - run.skipped === 1 ? "study" : "studies"}, {run.recovered ? "at least " : ""}{run.credits.toLocaleString("en-GB", { maximumFractionDigits: 1 })} credits used.{run.skipped ? ` ${run.skipped} could not be read.` : ""}</span>}
          </div>
          <AiError message={error} className="mt-3" />
        </>
      )}
    </div>
  );
}
