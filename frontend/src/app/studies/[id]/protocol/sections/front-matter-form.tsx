"use client";

import { useState, type ReactNode } from "react";
import type { ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import {
  MAX_ABBREVIATIONS, MAX_DEFINITIONS, MAX_SUPERVISORS, cleanFrontMatter, definitionsFromVariables, standardDeclaration, type FrontMatter,
} from "@/lib/protocol/front-matter";
import { Hint } from "@/components/ds/hint";
import { SaveBar, TextAreaField, TextField } from "./form-controls";
import { useSectionSave } from "./use-section-save";

const control = "min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60";
const linkButton = "self-start text-sm font-medium text-navy/75 hover:text-navy";

/** A part of the protocol document step, folded away until opened so the step stays short on a phone. */
export function Fold({ title, summary, children, open = false }: { title: string; summary?: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group rounded-lg border border-line">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium text-navy [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="shrink-0 text-xs font-normal text-navy/60">{summary}</span>
      </summary>
      <div className="flex flex-col gap-4 border-t border-line p-3">{children}</div>
    </details>
  );
}

/**
 * The title page details and front matter of the full protocol (20270316090000): registration number, submission statement,
 * institution, supervisors, declaration, abstract, abbreviations and operational definitions. Saved as one field.
 */
export function FrontMatterForm({ version, studyId, readOnly, variables }: {
  version: ProtocolVersionRow; studyId: string; readOnly: boolean; variables: VariableRow[];
}) {
  const [fm, setFm] = useState<FrontMatter>(() => cleanFrontMatter(version.front_matter, true));
  const clean = cleanFrontMatter(fm);
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : { front_matter: clean }, version);
  const set = (patch: Partial<FrontMatter>) => setFm((f) => ({ ...f, ...patch }));
  const supervisors = fm.supervisors ?? [];
  const abbreviations = fm.abbreviations ?? [];
  const definitions = fm.definitions ?? [];
  const fromVariables = definitionsFromVariables(clean, variables);

  const titleSummary = [clean.registration_number && "registration number", clean.supervisors?.length && `${clean.supervisors.length} supervisor${clean.supervisors.length === 1 ? "" : "s"}`].filter(Boolean).join(", ");
  const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : "");

  return (
    <div className="flex flex-col gap-3">
      <Fold title="Title page" summary={titleSummary}>
        <Hint>
          <p>Building the document puts these on its title page, with the study title and the principal investigator&apos;s name from Study identity. Supervisors also make the Approval page, with spaces to sign.</p>
        </Hint>
        <TextField label="Registration number" value={fm.registration_number ?? ""} onChange={(v) => set({ registration_number: v })} placeholder="e.g. 2025/HD07/12345U" disabled={readOnly} />
        <TextAreaField label="Institution" rows={3} value={fm.institution ?? ""} onChange={(v) => set({ institution: v })} placeholder={"University, college and department, one per line"} disabled={readOnly} />
        <TextAreaField label="Submission statement" rows={3} value={fm.statement ?? ""} onChange={(v) => set({ statement: v })} placeholder="As your university words it, e.g. A research proposal submitted in partial fulfilment of the requirements for the award of ..." disabled={readOnly} />
        <TextField label="Date on the title page" value={fm.date ?? ""} onChange={(v) => set({ date: v })} placeholder="e.g. October 2026" disabled={readOnly} />
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-navy/85">Supervisors</span>
          {supervisors.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input value={s.name} disabled={readOnly} aria-label={`Supervisor ${i + 1} name`} placeholder="Name, e.g. Dr. Jane Doe" className={control}
                onChange={(e) => set({ supervisors: supervisors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              {!readOnly && (
                <button type="button" aria-label={`Remove supervisor ${i + 1}`} className="rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5 sm:order-last"
                  onClick={() => set({ supervisors: supervisors.filter((_, j) => j !== i) })}>×</button>
              )}
              <input value={s.qualifications ?? ""} disabled={readOnly} aria-label={`Supervisor ${i + 1} qualifications`} placeholder="Qualifications, e.g. MBChB, MMed" className={`${control} col-span-2 sm:col-span-1`}
                onChange={(e) => set({ supervisors: supervisors.map((x, j) => (j === i ? { ...x, qualifications: e.target.value } : x)) })} />
            </div>
          ))}
          {!readOnly && supervisors.length < MAX_SUPERVISORS && (
            <button type="button" className={linkButton} onClick={() => set({ supervisors: [...supervisors, { name: "" }] })}>+ Add supervisor</button>
          )}
        </div>
      </Fold>

      <Fold title="Declaration" summary={clean.declaration ? "written" : ""}>
        <TextAreaField label="Declaration" value={fm.declaration ?? ""} onChange={(v) => set({ declaration: v })} disabled={readOnly} />
        {!readOnly && !fm.declaration?.trim() && (
          <button type="button" className={linkButton} onClick={() => set({ declaration: standardDeclaration(version.principal_investigator_name) })}>Use the usual wording</button>
        )}
      </Fold>

      <Fold title="Abstract" summary={clean.abstract ? `${clean.abstract.split(/\s+/).length} words` : ""}>
        <TextAreaField label="Abstract" rows={6} value={fm.abstract ?? ""} onChange={(v) => set({ abstract: v })} placeholder="Background, objectives, methods and how the results will be used" disabled={readOnly} />
      </Fold>

      <Fold title="List of abbreviations" summary={count(clean.abbreviations?.length ?? 0, "abbreviation")}>
        <Hint><p>The document lists them in alphabetical order.</p></Hint>
        {abbreviations.map((a, i) => (
          <div key={i} className="grid grid-cols-[6rem_1fr_auto] gap-2">
            <input value={a.short} disabled={readOnly} aria-label={`Abbreviation ${i + 1}`} placeholder="e.g. COPD" className={control}
              onChange={(e) => set({ abbreviations: abbreviations.map((x, j) => (j === i ? { ...x, short: e.target.value } : x)) })} />
            <input value={a.meaning} disabled={readOnly} aria-label={`Abbreviation ${i + 1} meaning`} placeholder="What it stands for" className={control}
              onChange={(e) => set({ abbreviations: abbreviations.map((x, j) => (j === i ? { ...x, meaning: e.target.value } : x)) })} />
            {!readOnly ? (
              <button type="button" aria-label={`Remove abbreviation ${i + 1}`} className="rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5"
                onClick={() => set({ abbreviations: abbreviations.filter((_, j) => j !== i) })}>×</button>
            ) : <span />}
          </div>
        ))}
        {!readOnly && abbreviations.length < MAX_ABBREVIATIONS && (
          <button type="button" className={linkButton} onClick={() => set({ abbreviations: [...abbreviations, { short: "", meaning: "" }] })}>+ Add abbreviation</button>
        )}
      </Fold>

      <Fold title="Operational definitions" summary={count(clean.definitions?.length ?? 0, "definition")}>
        {definitions.map((d, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-2">
            <div className="flex gap-2">
              <input value={d.term} disabled={readOnly} aria-label={`Term ${i + 1}`} placeholder="Term" className={`${control} flex-1`}
                onChange={(e) => set({ definitions: definitions.map((x, j) => (j === i ? { ...x, term: e.target.value } : x)) })} />
              {!readOnly && (
                <button type="button" aria-label={`Remove definition ${i + 1}`} className="rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5"
                  onClick={() => set({ definitions: definitions.filter((_, j) => j !== i) })}>×</button>
              )}
            </div>
            <textarea value={d.definition} disabled={readOnly} rows={2} aria-label={`Definition ${i + 1}`} placeholder="How the term is defined in this study" className={`${control} resize-y`}
              onChange={(e) => set({ definitions: definitions.map((x, j) => (j === i ? { ...x, definition: e.target.value } : x)) })} />
          </div>
        ))}
        {!readOnly && (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {definitions.length < MAX_DEFINITIONS && (
              <button type="button" className={linkButton} onClick={() => set({ definitions: [...definitions, { term: "", definition: "" }] })}>+ Add definition</button>
            )}
            {fromVariables.length > 0 && (
              <button type="button" className={linkButton} onClick={() => set({ definitions: [...definitions, ...fromVariables].slice(0, MAX_DEFINITIONS) })}>
                Add from variables ({fromVariables.length})
              </button>
            )}
          </div>
        )}
      </Fold>

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}
