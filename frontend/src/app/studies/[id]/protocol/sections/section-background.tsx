"use client";

import { useEffect, useState } from "react";
import { AiLabel } from "@/components/ai";
import { Hint } from "@/components/ds/hint";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { BACKGROUND_FIELDS, cleanBackground, foldBurden, isAiDraft, textMark, type Background, type BackgroundKey } from "@/lib/protocol/background";
import type { FieldDraft, Place } from "@/lib/protocol/background-ai";
import { citedSentenceOf, moveCitation, partParagraphs, splitSentences, type FieldCite } from "@/lib/protocol/background-cites";
import { countryName, siteRegion } from "@/lib/protocol/sites";
import { BackgroundCheck, FieldTools } from "./background-tools";
import { LiteratureReviewCard, type LiteratureReviewLink } from "./literature-review-card";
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
  literatureReview = null,
}: {
  version: ProtocolVersionRow;
  studyId: string;
  readOnly: boolean;
  references: ReferenceOption[];
  literatureReview?: LiteratureReviewLink | null;
}) {
  // An earlier protocol's three burden boxes open as the one box; the new shape is stored at the next save.
  const [bg, setBg] = useState<Background>(() => foldBurden(cleanBackground(version.background)));
  const [scope, setScope] = useState(version.scope ?? "");
  const patch = { background: cleanBackground(bg), scope };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const { update, snapshot } = useProtocolLive();
  const first = snapshot.sites?.[0];
  const place: Place = { country: first?.country ? countryName(first.country) : undefined, region: first?.country ? siteRegion(first) : undefined };

  useEffect(() => {
    update({ background: bg, scope });
  }, [bg, scope, update]);

  const setText = (k: BackgroundKey) => (v: string) => setBg((b) => ({ ...b, [k]: v }));
  const addRefs = (b: Background, k: BackgroundKey, ids: string[]): Background["refs"] => ({ ...b.refs, [k]: [...new Set([...(b.refs?.[k] ?? []), ...ids])] });
  const cite = (k: BackgroundKey) => (id: string) => setBg((b) => ({ ...b, refs: addRefs(b, k, [id]) }));
  // A draft is added after what is already written, and carries the AI label until the part is edited or accepted.
  const applyDraft = (k: BackgroundKey) => (d: FieldDraft) => setBg((b) => {
    const text = [b[k]?.trim(), d.text].filter(Boolean).join("\n\n");
    return { ...b, [k]: text, refs: addRefs(b, k, d.refIds), cites: { ...b.cites, [k]: [...(b.cites?.[k] ?? []), ...(d.cites ?? [])] }, ai: { ...b.ai, [k]: textMark(text) } };
  });
  const accept = (k: BackgroundKey) => setBg((b) => {
    const ai = { ...b.ai };
    delete ai[k];
    return { ...b, ai };
  });
  const toggleRef = (k: BackgroundKey, id: string) =>
    setBg((b) => {
      const cur = b.refs?.[k] ?? [];
      const removing = cur.includes(id);
      const next = removing ? cur.filter((x) => x !== id) : [...cur, id];
      return { ...b, refs: { ...b.refs, [k]: next }, ...(removing ? { cites: { ...b.cites, [k]: moveCitation(b.cites?.[k] ?? [], id, null) } } : {}) };
    });
  // The author chooses the sentence a reference supports; its citation goes inside that sentence, before the full stop.
  const placeRef = (k: BackgroundKey, id: string, sentence: string | null) =>
    setBg((b) => ({ ...b, cites: { ...b.cites, [k]: moveCitation(b.cites?.[k] ?? [], id, sentence) } }));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">Background and scope</h2>
        <Hint className="mt-1" label="How this section works">
          <p>Write each part in a few sentences. The full protocol download joins them into three sections: Background (the burden and what is known), Problem statement (the problem and the gap) and Justification.</p>
          <p>Cite papers from the project&apos;s References under each part. Find papers searches Europe PMC, OpenAlex and Semantic Scholar, worldwide, in your region or in your country, and saves what you pick to References. Draft writes a part only from the papers filed to this project, and leaves out any figure it cannot find in the paper it cites.</p>
          <p>Each citation goes inside the sentence it supports, before the full stop. Under each cited paper, choose that sentence; a drafted part has them chosen already.</p>
          <p>The burden of the problem and the scope are optional.</p>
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
          {isAiDraft(bg, f.key) && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-navy/70">
              <AiLabel note="Drafted by AI from the papers filed to this project. Check it against those papers, then edit it or accept it." />
              <span>Edit it or</span>
              {!readOnly && <button type="button" onClick={() => accept(f.key)} className="font-medium text-cobalt hover:underline">accept it</button>}
            </p>
          )}
          <FieldTools
            studyId={studyId}
            field={f.key}
            title={snapshot.study_title}
            place={place}
            papers={references.length}
            readOnly={readOnly}
            onCite={cite(f.key)}
            onUseDraft={applyDraft(f.key)}
          />
          <CitePicker
            references={references}
            selected={bg.refs?.[f.key] ?? []}
            text={bg[f.key] ?? ""}
            cites={bg.cites?.[f.key] ?? []}
            onToggle={(id) => toggleRef(f.key, id)}
            onPlace={(id, sentence) => placeRef(f.key, id, sentence)}
            disabled={readOnly}
          />
        </div>
      ))}
      <BackgroundCheck studyId={studyId} fields={bg} readOnly={readOnly} />
      <TextAreaField
        label="Scope of the study"
        value={scope}
        onChange={setScope}
        rows={3}
        placeholder="Where, who, what and when the study covers."
        disabled={readOnly}
      />
      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} disabled={readOnly} auto />
      <LiteratureReviewCard studyId={studyId} versionId={version.id} readOnly={readOnly} review={literatureReview} />
    </div>
  );
}

function CitePicker({ references, selected, text, cites, onToggle, onPlace, disabled }: {
  references: ReferenceOption[];
  selected: string[];
  text: string;
  cites: FieldCite[];
  onToggle: (id: string) => void;
  onPlace: (id: string, sentence: string | null) => void;
  disabled: boolean;
}) {
  const known = new Set(references.map((r) => r.id));
  const count = selected.filter((id) => known.has(id)).length;
  const sentences = partParagraphs(text).flatMap(splitSentences);
  const where = citedSentenceOf(text, selected, cites);
  const short = (s: string) => (s.length > 70 ? `${s.slice(0, 70)}...` : s);
  return (
    <details className="mt-1 text-xs text-navy/70">
      <summary className="cursor-pointer text-navy/60 hover:text-cobalt">
        {count ? `${count} reference${count === 1 ? "" : "s"} cited` : "Cite references"}
      </summary>
      {references.length === 0 ? (
        <p className="mt-1">No papers in this project yet. Use Find papers or Pick from my library above.</p>
      ) : (
        <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-control border border-line p-2">
          {references.map((r) => (
            <li key={r.id}>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={selected.includes(r.id)} onChange={() => onToggle(r.id)} disabled={disabled} />
                <span className="min-w-0 break-words">{r.label}</span>
              </label>
              {selected.includes(r.id) && sentences.length > 1 && (
                <select
                  aria-label={`Sentence that ${r.label} supports`}
                  className="ml-6 mt-1 block w-[calc(100%-1.5rem)] max-w-full truncate rounded-control border border-line bg-white px-1 py-0.5 text-xs"
                  value={String(where[r.id] ?? -1)}
                  onChange={(e) => { const i = Number(e.target.value); onPlace(r.id, i >= 0 ? sentences[i] : null); }}
                  disabled={disabled}
                >
                  <option value="-1">Choose the sentence it supports</option>
                  {sentences.map((s, i) => <option key={i} value={String(i)}>Cited after: {short(s)}</option>)}
                </select>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
