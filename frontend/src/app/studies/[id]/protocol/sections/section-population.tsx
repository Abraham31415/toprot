"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { SETTING_UNIT_OPTIONS } from "@/lib/protocol/options";
import { TextField, SaveBar } from "./form-controls";
import { CriteriaList } from "./criteria-list";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

export function SectionPopulation({
  version,
  studyId,
  readOnly,
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
}) {
  const [targetPopulation, setTargetPopulation] = useState(version.target_population ?? "");
  const [setting, setSetting] = useState(version.setting ?? "");
  const [inclusion, setInclusion] = useState<string[]>(version.inclusion_criteria ?? []);
  const [exclusion, setExclusion] = useState<string[]>(version.exclusion_criteria ?? []);
  const patch = {
    target_population: targetPopulation,
    setting,
    inclusion_criteria: inclusion.filter((c) => c.trim()),
    exclusion_criteria: exclusion.filter((c) => c.trim()),
  };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update, snapshot } = useProtocolLive();
  // The general units, plus the study's own sites (reorganisation plan, PR 9).
  const siteNames = [...new Set((snapshot.sites ?? []).map((x) => x.name).filter(Boolean))];
  const settingOptions = [...SETTING_UNIT_OPTIONS, ...(siteNames.length ? [{ group: "Your study sites", options: siteNames }] : [])];

  useEffect(() => {
    update({
      target_population: targetPopulation,
      setting,
      inclusion_criteria: inclusion,
      exclusion_criteria: exclusion,
    });
  }, [targetPopulation, setting, inclusion, exclusion, update]);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-navy">
        Population and eligibility
      </h2>
      <TextField
        label="Target population"
        value={targetPopulation}
        onChange={setTargetPopulation}
        suggest="target_population"
        disabled={readOnly}
      />
      <TextField
        label="Setting"
        value={setting}
        onChange={setSetting}
        options={settingOptions}
        placeholder="Search or type, e.g. Eye clinic, outpatient department"
        disabled={readOnly}
      />
      <CriteriaList label="Inclusion criteria" items={inclusion} onChange={setInclusion} suggest="inclusion_criteria" readOnly={readOnly} />
      <CriteriaList label="Exclusion criteria" items={exclusion} onChange={setExclusion} suggest="exclusion_criteria" readOnly={readOnly} />
      <SaveBar
        onSave={save}
        pending={pending}
        savedAt={savedAt}
        error={error}
        dirty={dirty}
        auto
        disabled={readOnly}
      />
    </div>
  );
}
