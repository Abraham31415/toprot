"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import {
  DESIGN_TOPICS, FAMILY_LABEL, cleanDesignDetails, designFamily, fieldsForDesign, hiddenAnswers, type DesignField,
} from "@/lib/protocol/design-details";
import { TextAreaField, TextField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

/**
 * The fields this study's design needs, on top of the common sections. Which fields show follows the study design as it is typed
 * in Study identity. Answers for fields the current design does not use are kept and listed, never deleted.
 */
export function SectionDesign({ version, studyId, readOnly }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean }) {
  const { update, snapshot } = useProtocolLive();
  const [details, setDetails] = useState<Record<string, string>>(() => cleanDesignDetails(version.design_details));
  // Saved whole: the object holds the answers of every design, so switching designs loses nothing.
  const patch = { design_details: cleanDesignDetails(details) };
  const stored = { design_details: cleanDesignDetails(version.design_details) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, stored);

  useEffect(() => {
    update({ design_details: cleanDesignDetails(details) });
  }, [details, update]);

  const design = snapshot.study_design;
  const family = designFamily(design);
  const fields = fieldsForDesign(design);
  const hidden = hiddenAnswers(design, details);
  const set = (k: string) => (v: string) => setDetails((d) => ({ ...d, [k]: v }));

  if (!family) {
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-navy">Design details</h2>
        <p className="text-sm text-navy/70">Choose a study design in Study identity first. This section then shows the fields that design needs, for example randomisation for a trial or the reference standard for a diagnostic accuracy study.</p>
      </div>
    );
  }

  // Group the fields by topic, in the catalogue's topic order.
  const groups = DESIGN_TOPICS.map((t) => ({ topic: t, fields: fields.filter((f) => f.topic === t.id) })).filter((g) => g.fields.length);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">Design details</h2>
        <p className="mt-1 text-sm text-navy/70">
          Fields for {FAMILY_LABEL[family]}, from your study design{design.trim() ? ` (${design.trim()})` : ""}. Fields marked * count towards completion.
        </p>
      </div>
      {fields.length === 0 && <p className="text-sm text-navy/70">This design needs no extra fields.</p>}
      {groups.map((g) => (
        <fieldset key={g.topic.id} className="flex flex-col gap-3 rounded-lg border border-line p-3 sm:p-4">
          <legend className="px-1 text-sm font-semibold text-navy">{g.topic.label}</legend>
          {g.fields.map((f) => <DesignInput key={f.key} field={f} value={details[f.key] ?? ""} onChange={set(f.key)} disabled={readOnly} />)}
        </fieldset>
      ))}
      {hidden.length > 0 && (
        <p role="note" className="rounded-md border border-line bg-paper px-3 py-2 text-xs text-navy/70">
          Kept from another study design and not shown for this one: {hidden.map((f) => f.label).join(", ")}. They come back if you change the design back.
        </p>
      )}
      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

function DesignInput({ field, value, onChange, disabled }: { field: DesignField; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const label = `${field.label}${field.required ? " *" : ""}`;
  return (
    <div className="flex flex-col gap-1">
      {field.options
        ? <TextField label={label} value={value} onChange={onChange} options={field.options} placeholder={field.placeholder} disabled={disabled} />
        : <TextAreaField label={label} value={value} onChange={onChange} rows={3} placeholder={field.placeholder} disabled={disabled} />}
      {field.hint && <p className="text-xs text-navy/60">{field.hint}</p>}
    </div>
  );
}
