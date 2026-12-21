"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Hint } from "@/components/ds/hint";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { BACKGROUND_FIELDS, cleanBackground, type Background, type BackgroundKey } from "@/lib/protocol/background";
import { TextAreaField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";

export type ReferenceOption = { id: string; label: string };

/**
 * Background, problem statement, justification and scope, asked for as short parts. The full protocol download joins the parts into
 * complete sections. Each part can cite references from the project's References tab.
 */
export function SectionBackground({
  version,
  studyId,
  readOnly,
  references,
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
  references: ReferenceOption[];
}) {
  const [bg, setBg] = useState<Background>(() => cleanBackground(version.background));
  const [scope, setScope] = useState(version.scope ?? "");
  const patch = { background: cleanBackground(bg), scope };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update } = useProtocolLive();

  useEffect(() => {
    update({ background: bg, scope });
  }, [bg, scope, update]);

  const setText = (k: BackgroundKey) => (v: string) => setBg((b) => ({ ...b, [k]: v }));
  const toggleRef = (k: BackgroundKey, id: string) =>
    setBg((b) => {
      const cur = b.refs?.[k] ?? [];
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      return { ...b, refs: { ...b.refs, [k]: next } };
    });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">Background and scope</h2>
        <Hint className="mt-1" label="How this section works">
          <p>Write each part in a few sentences. The full protocol download joins them into three sections: Background (the burden and what is known), Problem statement (the problem and the gap) and Justification.</p>
          <p>Cite papers from the project&apos;s References tab under each part. The burden figures and the scope are optional.</p>
        </Hint>
      </div>
      {BACKGROUND_FIELDS.map((f) => (
        <div key={f.key}>
          <TextAreaField
            label={`${f.label}${f.required ? " *" : ""}`}
            value={bg[f.key] ?? ""}
            onChange={setText(f.key)}
            rows={f.rows}
            placeholder={f.hint}
            disabled={readOnly}
          />
          <CitePicker
            references={references}
            selected={bg.refs?.[f.key] ?? []}
            onToggle={(id) => toggleRef(f.key, id)}
            disabled={readOnly}
            studyId={studyId}
          />
        </div>
      ))}
      <TextAreaField
        label="Scope of the study"
        value={scope}
        onChange={setScope}
        rows={3}
        placeholder="Where, who, what and when the study covers."
        disabled={readOnly}
      />
      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} disabled={readOnly} auto />
    </div>
  );
}

function CitePicker({ references, selected, onToggle, disabled, studyId }: {
  references: ReferenceOption[];
  selected: string[];
  onToggle: (id: string) => void;
  disabled: boolean;
  studyId: string;
}) {
  const known = new Set(references.map((r) => r.id));
  const count = selected.filter((id) => known.has(id)).length;
  return (
    <details className="mt-1 text-xs text-navy/70">
      <summary className="cursor-pointer text-navy/60 hover:text-cobalt">
        {count ? `${count} reference${count === 1 ? "" : "s"} cited` : "Cite references"}
      </summary>
      {references.length === 0 ? (
        <p className="mt-1">
          No references in this project yet. <Link href={`/studies/${studyId}/references`} className="text-cobalt underline">Add them in References</Link>.
        </p>
      ) : (
        <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-control border border-line p-2">
          {references.map((r) => (
            <li key={r.id}>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={selected.includes(r.id)} onChange={() => onToggle(r.id)} disabled={disabled} />
                <span className="min-w-0 break-words">{r.label}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
