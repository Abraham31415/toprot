"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { DesignHelpLink } from "@/components/design-help-link";
import type { StudySite } from "@/lib/protocol/sites";
import { StudySites } from "./study-sites";
import { TextField, TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

const LISTED = new Set(STUDY_DESIGN_OPTIONS.flatMap((g) => g.options));

export function SectionIdentity({
  version,
  studyId,
  readOnly,
  rememberedSites = [],
  suggestedDesign,
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
  /** Sites from the person's own earlier protocols. */
  rememberedSites?: StudySite[];
  /** A design the Study Design Assistant sent back (`?design=`). Offered, never applied until the person accepts it. */
  suggestedDesign?: string;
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

  const [offer, setOffer] = useState(
    !readOnly && suggestedDesign && LISTED.has(suggestedDesign) && suggestedDesign !== (version.study_design ?? "") ? suggestedDesign : "",
  );
  // Answered either way: drop ?design= from the address so a reload does not ask again.
  const closeOffer = (use: boolean) => {
    if (use && offer) set("study_design")(offer);
    setOffer("");
    const url = new URL(window.location.href);
    url.searchParams.delete("design");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  };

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
      {offer && (
        <div role="status" className="rounded-lg border border-cobalt/30 bg-cobalt/5 p-3 text-sm text-navy">
          <p>
            The Study Design Assistant suggests <span className="font-medium">{offer}</span>.
            {fields.study_design.trim() ? ` Your protocol says ${fields.study_design.trim()}.` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => closeOffer(true)} className="h-9 rounded-md bg-cobalt px-3 text-sm font-medium text-white hover:bg-cobalt-dark">
              Use it
            </button>
            <button type="button" onClick={() => closeOffer(false)} className="h-9 rounded-md px-3 text-sm font-medium text-navy/75 hover:bg-navy/5">
              {fields.study_design.trim() ? "Keep mine" : "Not now"}
            </button>
          </div>
        </div>
      )}
      <TextField
        label="Study design"
        value={fields.study_design}
        onChange={set("study_design")}
        options={STUDY_DESIGN_OPTIONS}
        placeholder="Search or type, e.g. cross-sectional"
        disabled={readOnly}
        aiAction={<DesignHelpLink returnPath={`/studies/${studyId}/protocol`} />}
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
