"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { objectiveLabels } from "@/lib/protocol/options";
import { cleanAnalysisPlan, objectiveOptions, type PlannedAnalysis } from "@/lib/protocol/objective-links";
import { CATEGORIES, METHODS, METHOD_BY_ID } from "@/lib/datastudio/engine/registry";
import { methodIdOf } from "@/lib/datastudio/planned";
import { Hint } from "@/components/ds/hint";
import { SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

const OTHER = "__other";

const emptyRow = (objective_ref = ""): PlannedAnalysis => ({ objective_ref, outcome: "", exposure: "", method: "" });

const control =
  "min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60";

/**
 * The analysis plan as rows, each tied to the objective it answers (reorganisation plan, PR 7). Saved on its own, so the rest of the
 * statistical plan still saves before the database update for this list has been applied.
 */
export function PlannedAnalyses({ version, studyId, readOnly }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean }) {
  const [rows, setRows] = useState<PlannedAnalysis[]>(() => cleanAnalysisPlan(version.analysis_plan));
  const patch = { analysis_plan: cleanAnalysisPlan(rows) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update, snapshot } = useProtocolLive();
  const options = objectiveOptions(snapshot.objectives, objectiveLabels(snapshot.study_design));
  const variables = snapshot.variables.filter((v) => v.variable_name.trim() && v.role !== "identifier");

  useEffect(() => {
    update({ analysis_plan: cleanAnalysisPlan(rows) });
  }, [rows, update]);

  const set = (i: number, p: Partial<PlannedAnalysis>) => setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...p } : r)));
  // Rows where the person chose to type a method Data Studio does not have (for example thematic analysis).
  const [typed, setTyped] = useState<Set<number>>(() => new Set());
  const pickMethod = (i: number, value: string) => {
    if (value === OTHER) { setTyped((t) => new Set(t).add(i)); set(i, { method_id: undefined, method: "" }); return; }
    setTyped((t) => { const n = new Set(t); n.delete(i); return n; });
    set(i, value ? { method_id: value, method: METHOD_BY_ID.get(value)?.label ?? "" } : { method_id: undefined, method: "" });
  };

  // A value that no longer matches an objective or variable stays visible, so nothing is lost without the person seeing it.
  const variableChoices = (current: string) => [
    ...variables.map((v) => ({ value: v.variable_slug, label: v.variable_name })),
    ...(current && !variables.some((v) => v.variable_slug === current) ? [{ value: current, label: `${current} (not in the variable list)` }] : []),
  ];

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div>
        <h3 className="text-sm font-semibold text-navy">Planned analyses</h3>
        <Hint className="mt-1">
          <p>Add one row for each analysis: the objective it answers, the outcome, the exposure or group compared (if any) and the method.</p>
          <p>Pick the method from Data Studio&apos;s list and the analysis can be run from Data Studio with its variables filled in. Its result is linked to the objective.</p>
        </Hint>
      </div>
      {!options.length && !rows.length ? (
        <p className="text-sm text-navy/65">Add your objectives first, then plan an analysis for each.</p>
      ) : (
        <>
          {rows.map((r, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-3">
              <div className="flex gap-2">
                <select
                  value={r.objective_ref}
                  disabled={readOnly}
                  aria-label={`Analysis ${i + 1} objective`}
                  onChange={(e) => set(i, { objective_ref: e.target.value })}
                  className={`${control} flex-1`}
                >
                  <option value="">Objective…</option>
                  {options.map((o) => (
                    <option key={o.ref} value={o.ref}>
                      {o.short}: {o.description.length > 70 ? `${o.description.slice(0, 70)}…` : o.description}
                    </option>
                  ))}
                  {r.objective_ref && !options.some((o) => o.ref === r.objective_ref) && <option value={r.objective_ref}>Removed objective</option>}
                </select>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Remove analysis ${i + 1}`}
                    onClick={() => { setRows((prev) => prev.filter((_, idx) => idx !== i)); setTyped(new Set()); }}
                    className="shrink-0 rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5"
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select value={r.outcome} disabled={readOnly} aria-label={`Analysis ${i + 1} outcome`} onChange={(e) => set(i, { outcome: e.target.value })} className={control}>
                  <option value="">Outcome…</option>
                  {variableChoices(r.outcome).map((v) => (
                    <option key={v.value} value={v.value}>{v.label}</option>
                  ))}
                </select>
                <select value={r.exposure} disabled={readOnly} aria-label={`Analysis ${i + 1} exposure or group`} onChange={(e) => set(i, { exposure: e.target.value })} className={control}>
                  <option value="">No exposure or group</option>
                  {variableChoices(r.exposure).map((v) => (
                    <option key={v.value} value={v.value}>{v.label}</option>
                  ))}
                </select>
                {(() => {
                  const id = methodIdOf(r);
                  const other = !id && (!!r.method || typed.has(i));
                  return (
                    <div className="flex min-w-0 flex-col gap-2">
                      <select value={id ?? (other ? OTHER : "")} disabled={readOnly} aria-label={`Analysis ${i + 1} method`} onChange={(e) => pickMethod(i, e.target.value)} className={control}>
                        <option value="">Method…</option>
                        {CATEGORIES.map((cat) => (
                          <optgroup key={cat} label={cat}>
                            {METHODS.filter((m) => m.category === cat).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                          </optgroup>
                        ))}
                        <option value={OTHER}>Other method (type it)</option>
                      </select>
                      {other && (
                        <input value={r.method} disabled={readOnly} aria-label={`Analysis ${i + 1} method name`} onChange={(e) => set(i, { method: e.target.value })} placeholder="For example: Thematic analysis" className={control} />
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          ))}
          {!readOnly && (
            <button
              type="button"
              onClick={() => setRows((prev) => [...prev, emptyRow(options.length === 1 ? options[0].ref : "")])}
              className="self-start text-sm font-medium text-navy/75 hover:text-navy"
            >
              + Add planned analysis
            </button>
          )}
          <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
        </>
      )}
    </div>
  );
}
