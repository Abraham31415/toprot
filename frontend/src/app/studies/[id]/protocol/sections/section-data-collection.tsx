"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

export function SectionDataCollection({
  version,
  studyId,
  readOnly,
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
}) {
  const [fields, setFields] = useState({
    data_collection_methods: version.data_collection_methods ?? "",
    data_sources: version.data_sources ?? "",
    data_management_plan: version.data_management_plan ?? "",
  });
  const patch = { ...fields };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update } = useProtocolLive();
  const set = (k: keyof typeof fields) => (v: string) => setFields((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    update({
      data_collection_methods: fields.data_collection_methods,
      data_sources: fields.data_sources,
      data_management_plan: fields.data_management_plan,
    });
  }, [fields, update]);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-navy">Data collection</h2>
      <TextAreaField
        label="Data collection methods"
        value={fields.data_collection_methods}
        onChange={set("data_collection_methods")}
        suggest="data_collection_methods"
        disabled={readOnly}
      />
      <TextAreaField
        label="Data sources"
        value={fields.data_sources}
        onChange={set("data_sources")}
        suggest="data_sources"
        placeholder="e.g. patient charts, ROP screening register, caregiver interview"
        disabled={readOnly}
      />
      <TextAreaField
        label="Data management plan"
        value={fields.data_management_plan}
        onChange={set("data_management_plan")}
        suggest="data_management_plan"
        placeholder="Storage, access control, backup, retention"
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
    </div>
  );
}
