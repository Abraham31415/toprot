"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { UGANDA_ETHICS_OPTIONS, type OptionGroup } from "@/lib/protocol/options";
import { hasCountry } from "@/lib/protocol/sites";
import { TextField, TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

export function SectionEthics({
  version,
  studyId,
  readOnly,
  rememberedEthics = [],
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
  /** Ethics committees named in the person's own earlier protocols. */
  rememberedEthics?: string[];
}) {
  const [fields, setFields] = useState({
    ethical_approval_body: version.ethical_approval_body ?? "",
    consent_process: version.consent_process ?? "",
    risks_and_benefits: version.risks_and_benefits ?? "",
    confidentiality_plan: version.confidentiality_plan ?? "",
  });
  const patch = { ...fields };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update, snapshot } = useProtocolLive();
  // Committees typed before come back as suggestions; the Ugandan committees and UNCST only when a site is in Uganda.
  const ethicsOptions: OptionGroup[] = [
    ...(rememberedEthics.length ? [{ group: "Your earlier committees", options: rememberedEthics }] : []),
    ...(hasCountry(snapshot.sites ?? [], "UG") ? UGANDA_ETHICS_OPTIONS : []),
  ];
  const set = (k: keyof typeof fields) => (v: string) => setFields((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    update({
      ethical_approval_body: fields.ethical_approval_body,
      consent_process: fields.consent_process,
    });
  }, [fields, update]);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-navy">
        Ethical considerations
      </h2>
      <TextField
        label="Ethical approval body"
        value={fields.ethical_approval_body}
        onChange={set("ethical_approval_body")}
        options={ethicsOptions.length ? ethicsOptions : undefined}
        placeholder="The research ethics committee that will review the study"
        disabled={readOnly}
      />
      <TextAreaField
        label="Consent process"
        value={fields.consent_process}
        onChange={set("consent_process")}
        suggest="consent_process"
        disabled={readOnly}
      />
      <TextAreaField
        label="Risks and benefits"
        value={fields.risks_and_benefits}
        onChange={set("risks_and_benefits")}
        suggest="risks_and_benefits"
        disabled={readOnly}
      />
      <TextAreaField
        label="Confidentiality plan"
        value={fields.confidentiality_plan}
        onChange={set("confidentiality_plan")}
        suggest="confidentiality_plan"
        disabled={readOnly}
      />
      <SaveBar
        onSave={save}
        pending={pending}
        savedAt={savedAt}
        error={error}
        dirty={dirty}
        auto
        disabled={readOnly}
      />
      <LimitationsAndDissemination version={version} studyId={studyId} readOnly={readOnly} />
    </div>
  );
}

/**
 * Chapter three's last two parts (20270316090000). Saved on their own, so the ethics fields above still save before the database
 * update for these is applied.
 */
function LimitationsAndDissemination({ version, studyId, readOnly }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean }) {
  const [fields, setFields] = useState({
    study_limitations: version.study_limitations ?? "",
    dissemination_plan: version.dissemination_plan ?? "",
  });
  const patch = { study_limitations: fields.study_limitations || null, dissemination_plan: fields.dissemination_plan || null };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  return (
    <div className="flex flex-col gap-4 border-t border-line pt-4">
      <h3 className="text-base font-semibold text-navy">Limitations and dissemination</h3>
      <TextAreaField
        label="Study limitations"
        value={fields.study_limitations}
        onChange={(v) => setFields((f) => ({ ...f, study_limitations: v }))}
        placeholder="What could weaken the findings, and how you will reduce it"
        disabled={readOnly}
      />
      <TextAreaField
        label="Dissemination of results"
        value={fields.dissemination_plan}
        onChange={(v) => setFields((f) => ({ ...f, dissemination_plan: v }))}
        placeholder="Who will hear the results and how, for example the department, the study sites, a conference and a journal"
        disabled={readOnly}
      />
      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}
