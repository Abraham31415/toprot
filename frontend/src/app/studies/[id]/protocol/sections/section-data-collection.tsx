"use client";

import { useEffect, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";
import { foldText } from "@/lib/protocol/folded-fields";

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
    // Data sources is part of the methods now; an earlier draft's sources show at the end of the methods.
    data_collection_methods: readOnly ? version.data_collection_methods ?? "" : foldText(version.data_collection_methods, version.data_sources, "Data sources"),
    data_management_plan: version.data_management_plan ?? "",
  });
  // The old field is emptied once its text is saved in the methods.
  const patch = { ...fields, ...(version.data_sources?.trim() ? { data_sources: null } : {}) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update } = useProtocolLive();
  const set = (k: keyof typeof fields) => (v: string) => setFields((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    update({
      data_collection_methods: fields.data_collection_methods,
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
        placeholder="How data are collected and from what sources, e.g. interview, examination, patient charts, screening register"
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
