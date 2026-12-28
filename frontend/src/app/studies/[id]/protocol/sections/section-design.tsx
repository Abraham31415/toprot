"use client";

import { useParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import {
  DESIGN_TOPICS, FAMILY_LABEL, cleanDesignDetails, designFamily, fieldsForDesign, hiddenAnswers, type DesignField,
} from "@/lib/protocol/design-details";
import { TextAreaField, TextField, SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { useProtocolLive } from "../protocol-context";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import { DESIGN_AI_LABEL, designAiMode, guidelineFor } from "@/lib/protocol/design-ai-spec";
import { checkDesignSection, suggestDesignField, type DesignCheckResult, type DesignSuggestResult } from "@/lib/protocol/design-ai";
import { Hint } from "@/components/ds/hint";

/**
 * The fields this study's design needs, on top of the common sections. Which fields show follows the study design as it is typed
 * in Study identity. Answers for fields the current design does not use are kept and listed, never deleted.
 */
export function SectionDesign({ version, studyId, readOnly }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean }) {
  const { update, snapshot } = useProtocolLive();
  const [details, setDetails] = useState<Record<string, string>>(() => cleanDesignDetails(version.design_details));
  // Saved whole: the object holds the answers of every design, so switching designs loses nothing.
  const patch = { design_details: cleanDesignDetails(details) };
  const stored = { design_details: cleanDesignDetails(version.design_details) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, stored);

  useEffect(() => {
    update({ design_details: cleanDesignDetails(details) });
  }, [details, update]);

  const design = snapshot.study_design;
  const family = designFamily(design);
  const fields = fieldsForDesign(design);
  const hidden = hiddenAnswers(design, details);
  const set = (k: string) => (v: string) => setDetails((d) => ({ ...d, [k]: v }));

  if (!family) {
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-navy">Design details</h2>
        <p className="text-sm text-navy/70">Choose a study design in Study identity first. This section then shows the fields that design needs, for example randomisation for a trial or the reference standard for a diagnostic accuracy study.</p>
      </div>
    );
  }

  // Group the fields by topic, in the catalogue's topic order.
  const groups = DESIGN_TOPICS.map((t) => ({ topic: t, fields: fields.filter((f) => f.topic === t.id) })).filter((g) => g.fields.length);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">Design details</h2>
        <p className="mt-1 text-sm text-navy/70">
          Fields for {FAMILY_LABEL[family]}, from your study design{design.trim() ? ` (${design.trim()})` : ""}. Fields marked * count towards completion.
        </p>
      </div>
      {fields.length === 0 && <p className="text-sm text-navy/70">This design needs no extra fields.</p>}
      {groups.map((g) => (
        <fieldset key={g.topic.id} className="flex flex-col gap-3 rounded-lg border border-line p-3 sm:p-4">
          <legend className="px-1 text-sm font-semibold text-navy">{g.topic.label}</legend>
          {g.fields.map((f) => <DesignInput key={f.key} field={f} value={details[f.key] ?? ""} onChange={set(f.key)} disabled={readOnly} />)}
        </fieldset>
      ))}
      {!readOnly && fields.length > 0 && <SectionCheck />}
      {hidden.length > 0 && (
        <p role="note" className="rounded-md border border-line bg-paper px-3 py-2 text-xs text-navy/70">
          Kept from another study design and not shown for this one: {hidden.map((f) => f.label).join(", ")}. They come back if you change the design back.
        </p>
      )}
      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

function DesignInput({ field, value, onChange, disabled }: { field: DesignField; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const routeStudyId = useParams<{ id: string }>()?.id ?? null;
  const label = `${field.label}${field.required ? " *" : ""}`;
  const { snapshot } = useProtocolLive();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<DesignSuggestResult | null>(null);
  const mode = designAiMode(field);
  const words = DESIGN_AI_LABEL[mode];
  const run = () => start(async () => setResult(await suggestDesignField(field.key, snapshot, crypto.randomUUID(), routeStudyId)));
  const button = (
    <AiButton onClick={run} busy={pending} label={result && !result.error ? `${words.label} again` : words.label} busyLabel={words.busy}
      aria-label={`${words.label}: ${field.label}`} className="shrink-0" />
  );
  const use = (text: string, how: "replace" | "append") => {
    onChange(how === "append" && value.trim() ? `${value.trimEnd()}\n\n${text}` : text);
    setResult(null);
  };
  return (
    <div className="flex flex-col gap-1">
      {field.options
        ? <TextField label={label} value={value} onChange={onChange} options={field.options} placeholder={field.placeholder ?? field.hint} disabled={disabled} aiAction={button} />
        : <TextAreaField label={label} value={value} onChange={onChange} rows={3} placeholder={field.placeholder ?? field.hint} disabled={disabled} aiAction={button} />}
      {result && (
        <div className="mt-1 rounded-lg border border-cobalt/25 bg-soft/40 p-3 text-sm" role="region" aria-label={`AI help: ${field.label}`}>
          <div className="mb-2 flex items-start justify-between gap-3">
            {result.error ? <p className="text-xs font-medium text-navy">No suggestion</p> : <AiLabel note={mode === "tidy" ? "AI tidied your own words and was told not to add any fact. Check every detail against the patient's record." : "This comes from AI using your protocol. Edit it to fit your study before you keep it."} />}
            <button type="button" onClick={() => setResult(null)} className="shrink-0 text-xs text-navy/65 hover:text-navy">Dismiss</button>
          </div>
          {result.error && <AiError message={result.error} />}
          {result.kind === "pick" && (
            <div className="rounded-md border border-line bg-white p-2.5">
              <p className="font-medium text-navy">{result.choice}</p>
              <p className="mt-1 text-xs text-navy/70">{result.reason}</p>
              <button type="button" onClick={() => use(result.choice, "replace")} className="mt-2 text-xs font-medium text-cobalt hover:underline">
                {value.trim() ? "Replace mine" : "Use this"}
              </button>
            </div>
          )}
          {result.kind === "text" && (
            <ul className="flex flex-col gap-2">
              {result.options.map((o, i) => (
                <li key={i} className="rounded-md border border-line bg-white p-2.5">
                  <p className="whitespace-pre-wrap break-words text-navy">{o}</p>
                  <div className="mt-2 flex gap-3">
                    <button type="button" onClick={() => use(o, "replace")} className="text-xs font-medium text-cobalt hover:underline">{value.trim() ? "Replace mine" : "Use this"}</button>
                    {value.trim() && mode !== "tidy" && <button type="button" onClick={() => use(o, "append")} className="text-xs font-medium text-cobalt hover:underline">Add after mine</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** One AI check of the whole section against the design's reporting guideline and the rest of the protocol. */
function SectionCheck() {
  const routeStudyId = useParams<{ id: string }>()?.id ?? null;
  const { snapshot } = useProtocolLive();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<AiMode>("standard");
  const [result, setResult] = useState<DesignCheckResult | null>(null);
  const guideline = guidelineFor(snapshot.study_design);
  if (!guideline) return null;
  const run = () => start(async () => setResult(await checkDesignSection(snapshot, crypto.randomUUID(), mode, routeStudyId)));
  return (
    <section aria-label="Check this section" className="flex flex-col gap-2 rounded-lg border border-line p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <AiButton onClick={run} busy={pending} label={result && !result.error ? "Check again" : "Check this section"} busyLabel="Checking..." />
        <AiModeSwitch value={mode} onChange={setMode} disabled={pending} />
        <Hint label="What this checks" compact>Looks for gaps against {guideline} and for anything that clashes with your objectives, sites or sample size.</Hint>
      </div>
      {result?.error && <AiError message={result.error} />}
      {result?.items && (
        <div className="flex flex-col gap-2">
          <AiLabel note="AI findings to weigh, not a verdict. You decide what to change." />
          {result.items.length === 0
            ? <p className="text-sm text-navy/75">No specific gaps or clashes found.</p>
            : (
              <ul className="flex flex-col gap-2">
                {result.items.map((it, i) => (
                  <li key={i} className="rounded-md border border-line bg-white p-2.5 text-sm">
                    {it.label && <p className="text-xs font-medium text-cobalt-dark">{it.label}</p>}
                    <p className="text-navy">{it.issue}</p>
                    {it.fix && <p className="mt-1 text-xs text-navy/70">{it.fix}</p>}
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </section>
  );
}
