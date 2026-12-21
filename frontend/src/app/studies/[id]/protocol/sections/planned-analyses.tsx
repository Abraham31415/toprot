"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { objectiveLabels } from "@/lib/protocol/options";
import { cleanAnalysisPlan, objectiveOptions, PLANNED_METHODS, type PlannedAnalysis } from "@/lib/protocol/objective-links";
import { Hint } from "@/components/ds/hint";
import { SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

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
          <p>Results saved in Data Studio can be linked to the same objectives, so each result traces back to its question.</p>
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
                    onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}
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
                <input
                  value={r.method}
                  disabled={readOnly}
                  list="planned-analysis-methods"
                  aria-label={`Analysis ${i + 1} method`}
                  onChange={(e) => set(i, { method: e.target.value })}
                  placeholder="Method, e.g. Logistic regression"
                  className={control}
                />
              </div>
            </div>
          ))}
          <datalist id="planned-analysis-methods">
            {PLANNED_METHODS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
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
