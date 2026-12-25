"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { ANALYSIS_SOFTWARE_OPTIONS, SIGNIFICANCE_OPTIONS } from "@/lib/protocol/options";
import { TextField, TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";
import { PlannedAnalyses } from "./planned-analyses";
import { foldText } from "@/lib/protocol/folded-fields";

export function SectionStatistics({
  version,
  studyId,
  readOnly,
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
}) {
  const [fields, setFields] = useState({
    // The primary analysis is part of the statistical methods and the analysis planned for each objective; an earlier draft's
    // primary analysis shows at the end of the methods.
    statistical_methods: readOnly ? version.statistical_methods ?? "" : foldText(version.statistical_methods, version.primary_analysis, "Primary analysis"),
    significance_level: String(version.significance_level ?? 0.05),
    analysis_software: version.analysis_software ?? "Stata",
  });
  // The old field is emptied once its text is saved in the methods.
  const patch = { ...fields, significance_level: parseFloat(fields.significance_level) || null, ...(version.primary_analysis?.trim() ? { primary_analysis: null } : {}) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update } = useProtocolLive();
  const set = (k: keyof typeof fields) => (v: string) => setFields((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    update({
      statistical_methods: fields.statistical_methods,
      significance_level: parseFloat(fields.significance_level) || null,
    });
  }, [fields, update]);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-navy">Statistical plan</h2>
      <TextAreaField
        label="Statistical methods"
        value={fields.statistical_methods}
        onChange={set("statistical_methods")}
        suggest="statistical_methods"
        disabled={readOnly}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Significance level (alpha)"
          value={fields.significance_level}
          options={SIGNIFICANCE_OPTIONS}
          onChange={set("significance_level")}
          disabled={readOnly}
        />
        <TextField
          label="Analysis software"
          value={fields.analysis_software}
          options={ANALYSIS_SOFTWARE_OPTIONS}
          onChange={set("analysis_software")}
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
      <PlannedAnalyses version={version} studyId={studyId} readOnly={readOnly} />
    </div>
  );
}
