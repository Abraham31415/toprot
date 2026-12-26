"use client";

import { useRef, useState } from "react";
import type { VariableRole, VariableRow, VariableType } from "@/lib/protocol/types";
import { VARIABLE_ROLES, VARIABLE_TYPES } from "@/lib/protocol/types";
import { assignSlugs, slugify } from "@/lib/protocol/slug";
import { SaveBar } from "./form-controls";
import { PickSuggestions, SuggestButton, useSuggest } from "./ai-suggest";
import { useSaveController } from "./use-section-save";
import { saveVariables } from "../actions";
import { useProtocolLive } from "../protocol-context";
import { objectiveLabels } from "@/lib/protocol/options";
import { cleanRefs, objectiveOptions } from "@/lib/protocol/objective-links";
import { THEME_LABELS, groupOfRole, themeOf } from "@/lib/protocol/framework";

type DraftVariable = {
  /** Identifies the row while editing: the stored row's id, or a new one for rows added here. */
  key: string;
  /** The stored slug. Links (framework, analyses, Data Studio, questionnaires) use it, so it stays when the name changes. "" for new rows. */
  variable_slug: string;
  variable_name: string;
  variable_type: VariableType;
  role: VariableRole;
  unit: string;
  measurement_timepoint: string;
  description: string;
  /** Refs of the objectives this variable serves. */
  objective_refs: string[];
  /** Its group in the conceptual framework, such as "Host factors"; empty for none. */
  variable_group: string;
  /** Codes and their labels (set in the Questionnaire Builder). Not edited here, but kept on every save. */
  value_labels: Record<string, string> | null;
};

let newRows = 0;
const newKey = () => `new-${++newRows}`;

function toDraft(v: VariableRow): DraftVariable {
  return {
    key: v.id || newKey(),
    variable_slug: v.variable_slug ?? "",
    variable_name: v.variable_name,
    variable_type: v.variable_type,
    role: v.role,
    unit: v.unit ?? "",
    measurement_timepoint: v.measurement_timepoint ?? "",
    description: v.description ?? "",
    objective_refs: cleanRefs(v.objective_refs),
    variable_group: v.variable_group ?? "",
    value_labels: v.value_labels ?? null,
  };
}

const TYPE_LABELS: Record<VariableType, string> = {
  continuous: "Continuous",
  categorical: "Categorical (nominal)",
  binary: "Binary (yes/no)",
  ordinal: "Ordinal",
  date: "Date / time",
  text: "Free text",
};

const ROLE_LABELS: Record<VariableRole, string> = {
  outcome: "Outcome",
  exposure: "Exposure",
  covariate: "Covariate / confounder",
  identifier: "Identifier",
  other: "Other",
};

const emptyDraft = (): DraftVariable => ({
  key: newKey(),
  variable_slug: "",
  variable_name: "",
  variable_type: "continuous",
  role: "other",
  unit: "",
  measurement_timepoint: "",
  description: "",
  objective_refs: [],
  variable_group: "",
  value_labels: null,
});

export function SectionVariables({
  versionId,
  studyId,
  variables,
  onChange,
  readOnly,
}: {
  versionId: string;
  studyId: string;
  variables: VariableRow[];
  onChange: (variables: VariableRow[]) => void;
  readOnly: boolean;
}) {
  const [drafts, setDrafts] = useState<DraftVariable[]>(
    variables.length ? variables.map(toDraft) : [emptyDraft()],
  );
  const { snapshot } = useProtocolLive();
  const options = objectiveOptions(snapshot.objectives, objectiveLabels(snapshot.study_design));
  const validRefs = new Set(options.map((o) => o.ref));
  // Slugs given to rows added here once they are saved, by row key, so a later rename keeps them too. A ref, not state, so recording
  // them does not change the form value and start another save.
  const savedSlugs = useRef(new Map<string, string>());
  const slugsOf = (list: DraftVariable[]) => assignSlugs(list.map((d) => ({ variable_name: d.variable_name, variable_slug: d.variable_slug || savedSlugs.current.get(d.key) || "" })));
  // Variables are saved with a replace-all write, which is atomic in the database (one transaction), so it
  // is safe to autosave; a failed save leaves the previous rows intact.
  const { save, pending, savedAt, error, dirty } = useSaveController(
    async (current: DraftVariable[]) => {
      const slugs = slugsOf(current);
      const kept = current.map((d, i) => ({ d, slug: slugs[i] })).filter(({ d }) => d.variable_name.trim());
      const payload = kept
        .map(({ d, slug }) => {
          return {
            variable_name: d.variable_name.trim(),
            variable_slug: slug,
            variable_type: d.variable_type,
            role: d.role,
            unit: d.unit || null,
            value_labels: d.value_labels,
            measurement_timepoint: d.measurement_timepoint || null,
            description: d.description || null,
            objective_refs: d.objective_refs,
            variable_group: d.variable_group.trim() || null,
          };
        });
      const result = await saveVariables(versionId, studyId, payload);
      if (result.error) return { error: result.error };
      for (const { d, slug } of kept) if (!d.variable_slug) savedSlugs.current.set(d.key, slug);
      return { savedAt: Date.now() };
    },
    // Links to objectives that were since removed are dropped. (Done here, not in the save function, which keeps the first render's values.)
    readOnly ? null : drafts.map((d) => ({ ...d, objective_refs: d.objective_refs.filter((r) => validRefs.has(r)) })),
    true,
  );

  const suggest = useSuggest("variables");
  const existingNames = new Set(drafts.map((d) => d.variable_name.trim().toLowerCase()).filter(Boolean));
  const suggestedNew =
    suggest.result?.kind === "variables" ? suggest.result.items.filter((v) => !existingNames.has(v.name.trim().toLowerCase())) : [];

  function recompute(next: DraftVariable[]) {
    setDrafts(next);
    const slugs = slugsOf(next);
    const rows: VariableRow[] = next.map((d, i) => {
      const slug = slugs[i];
      return {
        id: d.key,
        variable_name: d.variable_name,
        variable_slug: slug || slugify(`var_${i + 1}`),
        variable_type: d.variable_type,
        role: d.role,
        unit: d.unit || null,
        value_labels: d.value_labels,
        measurement_timepoint: d.measurement_timepoint || null,
        description: d.description || null,
        display_order: i,
        objective_refs: d.objective_refs,
        variable_group: d.variable_group.trim() || null,
      };
    });
    onChange(rows);
  }

  function update(i: number, patch: Partial<DraftVariable>) {
    recompute(drafts.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
  }

  // Groups offered for the framework: the ones already used here, then the usual themes.
  const groupChoices = [...new Set([...drafts.map((d) => d.variable_group.trim()).filter(Boolean), ...THEME_LABELS])];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">Variables</h2>
      </div>
      <datalist id={`variable-groups-${versionId}`}>
        {groupChoices.map((g) => <option key={g} value={g} />)}
      </datalist>

      {!readOnly && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-navy/85">Variable list</span>
          <SuggestButton onClick={suggest.run} pending={suggest.pending} again={!!suggest.result} label="variables" />
        </div>
      )}
      {suggest.result && (
        <PickSuggestions
          key={suggest.runId}
          result={suggest.result}
          items={suggestedNew.map((v) => ({
            label: `${v.name}${v.unit ? ` (${v.unit})` : ""}`,
            detail: `${ROLE_LABELS[v.role]} · ${TYPE_LABELS[v.type]}`,
          }))}
          onClose={suggest.clear}
          onAdd={(idx) => {
            const added = idx.map((i) => suggestedNew[i]).map((v) => ({
              ...emptyDraft(),
              variable_name: v.name,
              variable_type: v.type,
              role: v.role,
              unit: v.unit,
            }));
            recompute([...drafts.filter((d) => d.variable_name.trim()), ...added]);
            suggest.clear();
          }}
        />
      )}

      <div className="flex flex-col gap-3">
        {drafts.map((d, i) => (
          <div key={d.key} className="flex flex-col gap-2 rounded-lg border border-line p-3">
            <div className="flex gap-2">
              <input
                value={d.variable_name}
                disabled={readOnly}
                aria-label={`Variable ${i + 1} name`}
                onChange={(e) => update(i, { variable_name: e.target.value })}
                placeholder="Variable name, e.g. Birth weight"
                className="min-w-0 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60"
              />
              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Remove variable ${i + 1}`}
                  onClick={() => recompute(drafts.filter((_, idx) => idx !== i))}
                  className="shrink-0 rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5"
                >
                  ×
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={d.variable_type}
                disabled={readOnly}
                aria-label={`Variable ${i + 1} type`}
                onChange={(e) => update(i, { variable_type: e.target.value as VariableType })}
                className="min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none disabled:opacity-60"
              >
                {VARIABLE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
              <select
                value={d.role}
                disabled={readOnly}
                aria-label={`Variable ${i + 1} role`}
                onChange={(e) => update(i, { role: e.target.value as VariableRole })}
                className="min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none disabled:opacity-60"
              >
                {VARIABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
              <input
                value={d.unit}
                disabled={readOnly}
                aria-label={`Variable ${i + 1} unit`}
                onChange={(e) => update(i, { unit: e.target.value })}
                placeholder="Unit, e.g. mmHg, years"
                className="min-w-0 rounded-lg border border-line bg-white px-3 py-2 text-sm text-navy outline-none disabled:opacity-60"
              />
            </div>
            {groupOfRole(d.role) && (
              <input
                value={d.variable_group}
                disabled={readOnly}
                list={`variable-groups-${versionId}`}
                maxLength={80}
                aria-label={`Variable ${i + 1} group`}
                onChange={(e) => update(i, { variable_group: e.target.value })}
                placeholder={`Group in the framework${d.role === "outcome" ? ", e.g. Ocular manifestations" : `, e.g. ${themeOf(d.variable_name)?.label ?? "Host factors"}`}`}
                className="min-w-0 rounded-lg border border-line bg-white px-3 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60"
              />
            )}
            {options.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Objectives variable ${i + 1} serves`}>
                <span className="text-xs text-navy/60">Serves</span>
                {options.map((opt) => {
                  const on = d.objective_refs.includes(opt.ref);
                  return (
                    <button
                      key={opt.ref}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={on}
                      title={`${opt.label}: ${opt.description}`}
                      onClick={() =>
                        update(i, { objective_refs: on ? d.objective_refs.filter((r) => r !== opt.ref) : [...d.objective_refs, opt.ref] })
                      }
                      className={`rounded-full border px-2.5 py-0.5 text-xs disabled:opacity-60 ${
                        on ? "border-cobalt bg-cobalt text-white" : "border-line text-navy/70 hover:bg-navy/5"
                      }`}
                    >
                      {opt.short}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        {!readOnly && (
          <button
            type="button"
            onClick={() => recompute([...drafts, emptyDraft()])}
            className="self-start text-sm font-medium text-navy/75 hover:text-navy"
          >
            + Add variable
          </button>
        )}
      </div>

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}
