"use client";

import { useEffect, useRef, useState } from "react";
import { storedValues } from "@/lib/protocol/save-base";
import type { ObjectiveRow, ObjectiveType, ProtocolVersionRow } from "@/lib/protocol/types";
import { objectiveLabels } from "@/lib/protocol/options";
import { TextAreaField, SaveBar } from "./form-controls";
import { PickSuggestions, SuggestButton, useSuggest } from "./ai-suggest";
import { saveObjectives, saveProtocolSection } from "../actions";
import { useProtocolLive } from "../protocol-context";
import { useSaveController } from "./use-section-save";

type DraftObjective = { objective_type: ObjectiveType; description: string };

export function SectionObjectives({
  version,
  objectives,
  studyId,
  readOnly,
}: {
  version: ProtocolVersionRow;
  objectives: ObjectiveRow[];
  studyId: string;
  readOnly: boolean;
}) {
  const [researchQuestion, setResearchQuestion] = useState(version.research_question ?? "");
  const [items, setItems] = useState<DraftObjective[]>(
    objectives.length
      ? objectives.map((o) => ({ objective_type: o.objective_type, description: o.description }))
      : [{ objective_type: "primary", description: "" }],
  );
  // Objectives are saved with a replace-all write, which is atomic in the database (one transaction), so it
  // is safe to autosave; a failed save leaves the previous rows intact.
  // The research question is saved with compare-and-set like the other text sections, so it needs the stored value as its baseline;
  // without one the server sees any existing text as a colleague's change and refuses the save.
  const base = useRef<Record<string, unknown>>(storedValues(version, ["research_question"]));
  const { save, pending, savedAt, error, dirty } = useSaveController(
    async (p: { researchQuestion: string; items: DraftObjective[] }) => {
      const [sectionResult, objectivesResult] = await Promise.all([
        saveProtocolSection(version.id, studyId, { research_question: p.researchQuestion }, base.current),
        saveObjectives(version.id, studyId, p.items),
      ]);
      if (!sectionResult.error) base.current = { research_question: p.researchQuestion };
      const err = sectionResult.error ?? objectivesResult.error;
      return err ? { error: err } : { savedAt: Date.now() };
    },
    readOnly ? null : { researchQuestion, items },
    true,
  );
  const { update: updateLive, snapshot } = useProtocolLive();
  const labels = objectiveLabels(snapshot.study_design);
  const suggest = useSuggest("objectives");
  const suggested =
    suggest.result?.kind === "objectives"
      ? [
          { objective_type: "primary" as const, description: suggest.result.general },
          ...suggest.result.specific.map((d) => ({ objective_type: "secondary" as const, description: d })),
        ]
      : [];

  useEffect(() => {
    updateLive({ research_question: researchQuestion, objectives: items });
  }, [researchQuestion, items, updateLive]);

  function update(i: number, patch: Partial<DraftObjective>) {
    setItems((prev) => prev.map((o, idx) => (idx === i ? { ...o, ...patch } : o)));
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-navy">
        Research question &amp; objectives
      </h2>
      <TextAreaField
        label="Research question"
        value={researchQuestion}
        onChange={setResearchQuestion}
        suggest="research_question"
        rows={3}
        disabled={readOnly}
      />

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-navy/85">Objectives</span>
          {!readOnly && (
            <SuggestButton onClick={suggest.run} pending={suggest.pending} again={!!suggest.result} label="objectives" />
          )}
        </div>
        {suggest.result && (
          <PickSuggestions
            key={suggest.runId}
            result={suggest.result}
            items={suggested.map((o) => ({
              label: o.description,
              detail: o.objective_type === "primary" ? labels.primary : labels.secondary,
            }))}
            onClose={suggest.clear}
            onAdd={(idx) => {
              const picked = idx.map((i) => suggested[i]);
              setItems((prev) => {
                const kept = prev.filter((o) => o.description.trim());
                // Only one general/primary objective: a picked one replaces an empty or existing one.
                const pickedPrimary = picked.find((o) => o.objective_type === "primary");
                const rest = kept.filter((o) => !(pickedPrimary && o.objective_type === "primary"));
                return [...(pickedPrimary ? [pickedPrimary] : []), ...rest, ...picked.filter((o) => o !== pickedPrimary)];
              });
              suggest.clear();
            }}
          />
        )}
        {items.map((o, i) => (
          <div key={i} className="flex items-start gap-2">
            <select
              value={o.objective_type}
              disabled={readOnly}
              onChange={(e) => update(i, { objective_type: e.target.value as ObjectiveType })}
              aria-label={`Objective ${i + 1} type`}
              className="w-28 shrink-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60"
            >
              <option value="primary">{labels.primary}</option>
              <option value="secondary">{labels.secondary}</option>
            </select>
            <textarea
              value={o.description}
              disabled={readOnly}
              rows={2}
              aria-label={`Objective ${i + 1}`}
              onChange={(e) => update(i, { description: e.target.value })}
              placeholder={o.objective_type === "primary" ? "To determine ..." : "To describe / assess / compare ..."}
              className="min-w-0 flex-1 resize-y rounded-lg border border-line bg-white px-3 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60"
            />
            {!readOnly && (
              <button
                type="button"
                aria-label={`Remove objective ${i + 1}`}
                onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
                className="shrink-0 self-stretch rounded-lg border border-line px-2.5 text-navy/65 hover:bg-navy/5"
              >
                ×
              </button>
            )}
          </div>
        ))}
        {!readOnly && (
          <button
            type="button"
            onClick={() => setItems((prev) => [...prev, { objective_type: "secondary", description: "" }])}
            className="self-start text-sm font-medium text-navy/75 hover:text-navy"
          >
            + Add objective
          </button>
        )}
      </div>

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}
