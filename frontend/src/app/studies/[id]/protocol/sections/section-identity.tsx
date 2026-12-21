"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import type { StudySite } from "@/lib/protocol/sites";
import { StudySites } from "./study-sites";
import { TextField, TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

export function SectionIdentity({
  version,
  studyId,
  readOnly,
  rememberedSites = [],
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
  /** Sites from the person's own earlier protocols. */
  rememberedSites?: StudySite[];
}) {
  const [fields, setFields] = useState({
    study_title: version.study_title ?? "",
    short_title: version.short_title ?? "",
    study_design: version.study_design ?? "",
    principal_investigator_name: version.principal_investigator_name ?? "",
    anticipated_start_date: version.anticipated_start_date ?? "",
    anticipated_end_date: version.anticipated_end_date ?? "",
  });
  const patch = {
    ...fields,
    anticipated_start_date: fields.anticipated_start_date || null,
    anticipated_end_date: fields.anticipated_end_date || null,
  };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update } = useProtocolLive();

  const set = (k: keyof typeof fields) => (v: string) => setFields((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    update({ study_title: fields.study_title, study_design: fields.study_design });
  }, [fields, update]);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-navy">Study identity</h2>
      <TextAreaField label="Full study title" rows={2} value={fields.study_title} onChange={set("study_title")} disabled={readOnly} />
      <TextField
        label="Short title"
        value={fields.short_title}
        onChange={set("short_title")}
        suggest="short_title"
        disabled={readOnly}
      />
      <TextField
        label="Study design"
        value={fields.study_design}
        onChange={set("study_design")}
        options={STUDY_DESIGN_OPTIONS}
        placeholder="Search or type, e.g. cross-sectional"
        disabled={readOnly}
      />
      <TextField
        label="Principal investigator"
        value={fields.principal_investigator_name}
        onChange={set("principal_investigator_name")}
        disabled={readOnly}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Anticipated start date"
          type="date"
          value={fields.anticipated_start_date}
          onChange={set("anticipated_start_date")}
          disabled={readOnly}
        />
        <TextField
          label="Anticipated end date"
          type="date"
          value={fields.anticipated_end_date}
          onChange={set("anticipated_end_date")}
          disabled={readOnly}
        />
      </div>
      <SaveBar
        onSave={save}
        pending={pending}
        savedAt={savedAt}
        error={error}
        dirty={dirty}
        auto
        disabled={readOnly}
      />
      {/* Sites save on their own (reorganisation plan, PR 9), so the fields above still save before that database update. */}
      <div className="border-t border-line pt-4">
        <StudySites version={version} studyId={studyId} readOnly={readOnly} remembered={rememberedSites} />
      </div>
    </div>
  );
}
