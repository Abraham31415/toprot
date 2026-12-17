"use client";

import { useState } from "react";
import type { VariableRole, VariableRow, VariableType } from "@/lib/protocol/types";
import { VARIABLE_ROLES, VARIABLE_TYPES } from "@/lib/protocol/types";
import { slugify, uniqueSlug } from "@/lib/protocol/slug";
import { SaveBar } from "./form-controls";
import { PickSuggestions, SuggestButton, useSuggest } from "./ai-suggest";
import { useSaveController } from "./use-section-save";
import { saveVariables } from "../actions";

type DraftVariable = {
  variable_name: string;
  variable_type: VariableType;
  role: VariableRole;
  unit: string;
  measurement_timepoint: string;
  description: string;
};

function toDraft(v: VariableRow): DraftVariable {
  return {
    variable_name: v.variable_name,
    variable_type: v.variable_type,
    role: v.role,
    unit: v.unit ?? "",
    measurement_timepoint: v.measurement_timepoint ?? "",
    description: v.description ?? "",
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
  variable_name: "",
  variable_type: "continuous",
  role: "other",
  unit: "",
  measurement_timepoint: "",
  description: "",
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
  // Variables are saved with a replace-all write, which is atomic in the database (one transaction), so it
  // is safe to autosave; a failed save leaves the previous rows intact.
  const { save, pending, savedAt, error, dirty } = useSaveController(
    async (current: DraftVariable[]) => {
      const taken = new Set<string>();
      const payload = current
        .filter((d) => d.variable_name.trim())
        .map((d) => {
          const slug = uniqueSlug(d.variable_name, taken);
          taken.add(slug);
          return {
            variable_name: d.variable_name.trim(),
            variable_slug: slug,
            variable_type: d.variable_type,
            role: d.role,
            unit: d.unit || null,
            value_labels: null,
            measurement_timepoint: d.measurement_timepoint || null,
            description: d.description || null,
          };
        });
      const result = await saveVariables(versionId, studyId, payload);
      return result.error ? { error: result.error } : { savedAt: Date.now() };
    },
    readOnly ? null : drafts,
    true,
  );

  const suggest = useSuggest("variables");
  const existingNames = new Set(drafts.map((d) => d.variable_name.trim().toLowerCase()).filter(Boolean));
  const suggestedNew =
    suggest.result?.kind === "variables" ? suggest.result.items.filter((v) => !existingNames.has(v.name.trim().toLowerCase())) : [];

  function recompute(next: DraftVariable[]) {
    setDrafts(next);
    const taken = new Set<string>();
    const rows: VariableRow[] = next.map((d, i) => {
      const slug = d.variable_name.trim() ? uniqueSlug(d.variable_name, taken) : "";
      if (slug) taken.add(slug);
      return {
        id: variables[i]?.id ?? `draft-${i}`,
        variable_name: d.variable_name,
        variable_slug: slug || slugify(`var_${i + 1}`),
        variable_type: d.variable_type,
        role: d.role,
        unit: d.unit || null,
        value_labels: null,
        measurement_timepoint: d.measurement_timepoint || null,
        description: d.description || null,
        display_order: i,
      };
    });
    onChange(rows);
  }

  function update(i: number, patch: Partial<DraftVariable>) {
    recompute(drafts.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">Variables</h2>
      </div>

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
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-3">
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
