"use client";

import { useState } from "react";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { saveWorksToStudy } from "@/app/literature/actions";
import type { LitSource } from "@/lib/literature/types";
import { CAUTIONS, neededFields, searchWords, type Figure } from "@/lib/protocol/figures";
import { computeObjective, type InputSource, type ObjectiveCalc } from "@/lib/protocol/objective-sample-size";
import { findFigures } from "../figure-actions";

const control = "w-full min-w-0 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-navy outline-none focus:border-navy/35";

/** What the protocol says about the study a figure came from: who, how many, where. */
const detailOf = (f: Figure) => [f.population, f.n ? `${f.n.toLocaleString("en-GB")} participants` : null, f.place, f.ci ? `confidence interval ${f.ci}` : null].filter(Boolean).join(", ");

/** Published figures for one objective's calculation, to pick from. Picking fills the input and keeps the study it came from. */
export function FigureFinder({ studyId, label, objective, question, calc, onUse }: {
  studyId: string; label: string; objective: string; question?: string | null; calc: ObjectiveCalc; onUse: (field: string, value: number, source: InputSource) => void;
}) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState(() => searchWords(objective, calc.method));
  const [busy, setBusy] = useState<"saved" | "databases" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ figures: Figure[]; dropped: number; read: number; credits: number; from: "saved" | "databases" } | null>(null);
  const [using, setUsing] = useState<string | null>(null);
  const fields = neededFields(calc.method);
  if (!fields.length) return null;

  async function find(from: "saved" | "databases") {
    setBusy(from); setError(null); setFound(null);
    const r = await findFigures(studyId, { method: calc.method, objective, question, from, words }, crypto.randomUUID()).catch(() => ({ ok: false as const, error: "The connection was lost. Try again." }));
    setBusy(null);
    if (r.ok) setFound({ ...r, from }); else setError(r.error);
  }

  async function use(f: Figure) {
    setUsing(f.id); setError(null);
    let refId = f.refId;
    // A paper from the databases is saved to the project first, so the protocol can cite it.
    if (!refId && f.record) {
      const r = await saveWorksToStudy(studyId, [{ ...f.record, source: f.record.source as LitSource }]).catch(() => null);
      refId = r?.referenceIds?.[0] ?? null;
      if (!refId) { setUsing(null); setError(r?.error ?? r?.failed[0]?.reason ?? "The paper could not be saved to the project, so the figure was not used. Try again."); return; }
    }
    setUsing(null);
    if (refId) onUse(f.field, f.value, { value: f.value, shown: f.shown, refId, label: f.label, detail: detailOf(f) });
  }

  if (!open) return <AiButton label="Find published figures" size="sm" className="self-start" aria-label={`Find published figures for ${label}`} onClick={() => setOpen(true)} />;
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-cobalt/40 bg-soft/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-navy">Published figures</p>
          <p className="text-xs text-navy/65">For: {fields.map((f) => f.label.toLowerCase()).join(", ")}. Usually 30 to 80 credits. Paid plans.</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-navy/60 underline">Close</button>
      </div>
      <AiButton label="Look in my saved papers" busyLabel="Reading..." busy={busy === "saved"} disabled={!!busy} className="self-start" onClick={() => void find("saved")} />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-xs text-navy/75">Or search the databases
          <input value={words} maxLength={200} onChange={(e) => setWords(e.target.value)} className={`${control} mt-1`} />
        </label>
        <AiButton label="Search" busyLabel="Searching..." busy={busy === "databases"} disabled={!!busy || words.trim().length < 3} onClick={() => void find("databases")} />
      </div>
      <AiError message={error} />
      {found && (
        <div className="flex flex-col gap-2">
          <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-navy/70">
            <AiLabel note="Found by AI in the papers read. Check the quote and the paper before you use a figure." />
            {found.figures.length ? `${found.figures.length} ${found.figures.length === 1 ? "figure" : "figures"}` : "No figure that fits"} in {found.read} {found.read === 1 ? "paper" : "papers"}, {found.credits.toLocaleString("en-GB", { maximumFractionDigits: 0 })} credits.
            {found.dropped > 0 && ` Left out ${found.dropped} that could not be confirmed.`}
            {!found.figures.length && (found.from === "saved" ? " Try the databases." : " Try fewer or different words.")}
          </p>
          <ul className="flex flex-col gap-2">
            {found.figures.map((f) => {
              const size = computeObjective({ ...calc, inputs: { ...calc.inputs, [f.field]: f.value } });
              const inUse = calc.inputs[f.field] === f.value && calc.sources?.[f.field]?.label === f.label;
              return (
                <li key={f.id} className={`rounded-lg border bg-white p-3 ${inUse ? "border-cobalt" : "border-line"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-sm text-navy"><strong className="text-base">{f.shown}</strong>{f.ci && <span className="text-navy/70"> (CI {f.ci})</span>}
                      {fields.length > 1 && <span className="block text-xs text-navy/65">{fields.find((x) => x.id === f.field)?.label}</span>}</p>
                    <button type="button" disabled={!!using || inUse} onClick={() => void use(f)} aria-label={`Use ${f.shown} from ${f.label}`}
                      className="min-h-9 rounded-md border border-cobalt bg-white px-3 text-sm font-medium text-cobalt hover:bg-cobalt hover:text-white disabled:opacity-60">{inUse ? "In use" : using === f.id ? "Saving the paper..." : "Use"}</button>
                  </div>
                  <p className="mt-1 text-xs text-navy/80">{[f.population, f.n ? `n = ${f.n.toLocaleString("en-GB")}` : null, f.place].filter(Boolean).join(" · ")}</p>
                  {f.cautions.length > 0 && <p className="mt-1.5 flex flex-wrap gap-1">{f.cautions.map((c) => <span key={c} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900">{CAUTIONS[c]}</span>)}</p>}
                  <blockquote className="mt-1.5 border-l-2 border-line pl-2 text-xs italic text-navy/80">&ldquo;{f.quote}&rdquo;</blockquote>
                  <p className="mt-1 text-xs text-navy/70">{f.label}: {f.title}{f.page ? `, PDF page ${f.page}` : ""} {f.link && <a href={f.link} target="_blank" rel="noopener noreferrer" className="text-cobalt underline">Open</a>}</p>
                  {size?.ok && <p className="mt-1 text-xs text-navy">With this figure: <strong>{size.n.toLocaleString("en-GB")}</strong> participants before adjustments.</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
