"use client";

import type { StudySite } from "@/lib/protocol/sites";
import { useCallback, useMemo, useState } from "react";
import type { ObjectiveRow, ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import { SECTION_LABELS, buildInitialSnapshot, hiddenSections, sectionLabelFor, visibleSections, type QualitySnapshot, type SectionKey } from "@/lib/protocol/quality";
import { computeCompletion } from "@/lib/protocol/completion";
import { ProtocolLiveContext } from "./protocol-context";
import { DataDictionaryPreview } from "./data-dictionary-preview";
import { QualityPanel } from "./quality-panel";
import { SectionIdentity } from "./sections/section-identity";
import { SectionObjectives } from "./sections/section-objectives";
import { SectionPopulation } from "./sections/section-population";
import { SectionVariables } from "./sections/section-variables";
import { SectionStatistics } from "./sections/section-statistics";
import { SectionSampleSize } from "./sections/section-sample-size";
import { ConceptualFramework } from "./sections/conceptual-framework";
import { ProtocolDocumentCard, type ProtocolDocumentLink } from "./sections/protocol-document-card";
import { FrontMatterForm } from "./sections/front-matter-form";
import { AppendixForms } from "./sections/appendix-forms";
import { SectionDataCollection } from "./sections/section-data-collection";
import { SectionEthics } from "./sections/section-ethics";
import { SectionDesign } from "./sections/section-design";
import { SectionBackground, type ReferenceOption } from "./sections/section-background";
import type { LiteratureReviewLink } from "./sections/literature-review-card";

/** A step on the section row: one of the protocol's sections, or the protocol document at the end. */
type Step = SectionKey | "document";


export function ProtocolForm({
  studyId,
  studyTitle,
  version,
  objectives,
  variables: initialVariables,
  currentEnrollment,
  readOnly,
  references = [],
  literatureReview = null,
  protocolDocument = null,
  rememberedSites = [],
  rememberedEthics = [],
  suggestedDesign,
  initialStep,
}: {
  studyId: string;
  studyTitle: string;
  version: ProtocolVersionRow;
  objectives: ObjectiveRow[];
  variables: VariableRow[];
  currentEnrollment: number | null;
  readOnly: boolean;
  /** The project's references, for citing in the background parts. */
  references?: ReferenceOption[];
  /** Chapter two, the literature review document, if this version has one. */
  literatureReview?: LiteratureReviewLink | null;
  /** The full protocol document in Writing, if this version has one. */
  protocolDocument?: ProtocolDocumentLink | null;
  /** Sites and ethics committees from the person's own earlier protocols, suggested again. */
  rememberedSites?: StudySite[];
  rememberedEthics?: string[];
  /** A design the Study Design Assistant sent back, offered in the identity section. */
  suggestedDesign?: string;
  /** The step to open on, from the page address (?step=document opens the protocol document). */
  initialStep?: string;
}) {
  // The ten sections, then the protocol document as the last step on the same row.
  const [active, setActive] = useState<Step>(() => (initialStep === "document" ? "document" : "identity"));
  const [variables, setVariables] = useState<VariableRow[]>(initialVariables);
  const [snapshot, setSnapshot] = useState<QualitySnapshot>(() =>
    buildInitialSnapshot(version, objectives, initialVariables, currentEnrollment),
  );

  const completion = useMemo(() => computeCompletion(snapshot), [snapshot]);
  const byKey = new Map(completion.sections.map((s) => [s.key, s]));
  // The sections this design uses, numbered in order. Hidden ones keep their answers and come back if the design changes.
  const SECTIONS = visibleSections(snapshot.study_design).map((key, i) => ({ key, label: `${i + 1}. ${sectionLabelFor(key, snapshot.study_design)}` }));
  const hidden = hiddenSections(snapshot.study_design);
  const STEPS: Step[] = [...SECTIONS.map((s) => s.key), "document"];
  const activeIndex = STEPS.indexOf(active);

  const updateLive = useCallback(
    (patch: Partial<QualitySnapshot>) => setSnapshot((s) => ({ ...s, ...patch })),
    [],
  );

  // Keep the live snapshot's variables in step with the variables list. Adjusted while rendering, as React recommends for
  // state that follows a prop, rather than in an effect that renders twice.
  const [syncedVariables, setSyncedVariables] = useState(variables);
  if (syncedVariables !== variables) {
    setSyncedVariables(variables);
    setSnapshot((s) => ({ ...s, variables }));
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-x-8">
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-xl font-semibold text-navy">{studyTitle}</h1>
          <p className="text-sm text-navy/65">
            Protocol v{version.version_number} · {version.status}
            {readOnly && " · read-only"}
          </p>
        </div>
        <div className="w-full shrink-0 sm:w-56 sm:text-right">
          <p className="whitespace-nowrap text-sm font-medium text-navy/85">
            {completion.completeSections} of {SECTIONS.length} sections complete
          </p>
          <p className="text-xs text-navy/65">{completion.percent}% of fields filled</p>
          <div
            className="mt-1 h-2 overflow-hidden rounded-full bg-navy/10"
            role="progressbar"
            aria-label="Protocol completion"
            aria-valuenow={completion.percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full bg-teal transition-all" style={{ width: `${completion.percent}%` }} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_1fr_320px]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {SECTIONS.map((s) => {
            const c = byKey.get(s.key)!;
            const isActive = active === s.key;
            return (
              <button
                key={s.key}
                onClick={() => setActive(s.key)}
                aria-current={isActive ? "step" : undefined}
                title={c.complete ? "Complete" : `Still needed: ${c.missing.join(", ")}`}
                className={`flex shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors lg:shrink lg:whitespace-normal ${
                  isActive
                    ? "bg-cobalt text-white"
                    : "text-navy/75 hover:bg-navy/5"
                }`}
              >
                <span className="min-w-0">{s.label}</span>
                <span
                  className={`shrink-0 text-xs tabular-nums ${isActive ? "text-white/80" : c.complete ? "text-teal-ink" : "text-navy/55"}`}
                  aria-label={c.complete ? "complete" : `${c.filled} of ${c.total} filled`}
                >
                  {c.complete ? "✓" : `${c.filled}/${c.total}`}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setActive("document")}
            aria-current={active === "document" ? "step" : undefined}
            title={protocolDocument ? "Built" : "Not built yet"}
            className={`flex shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors lg:shrink lg:whitespace-normal ${
              active === "document" ? "bg-cobalt text-white" : "text-navy/75 hover:bg-navy/5"
            }`}
          >
            <span className="min-w-0">{SECTIONS.length + 1}. Protocol document</span>
            {protocolDocument && (
              <span className={`shrink-0 text-xs ${active === "document" ? "text-white/80" : "text-teal-ink"}`} aria-label="built">✓</span>
            )}
          </button>
          {hidden.length > 0 && (
            <p className="hidden px-3 pt-2 text-xs text-navy/60 lg:block">
              Not used for {snapshot.study_design.trim() || "this design"}: {hidden.map((k) => SECTION_LABELS[k].toLowerCase()).join(", ")}. Anything already written there is kept.
            </p>
          )}
        </nav>

        <ProtocolLiveContext.Provider value={{ update: updateLive, snapshot, studyId }}>
          <div className="min-w-0 rounded-xl border border-line bg-white p-4 sm:p-6">
            {active === "identity" && (
              <SectionIdentity version={version} studyId={studyId} readOnly={readOnly} rememberedSites={rememberedSites} suggestedDesign={suggestedDesign} />
            )}
            {active === "background" && (
              <SectionBackground version={version} studyId={studyId} readOnly={readOnly} references={references} literatureReview={literatureReview} />
            )}
            {active === "objectives" && (
              <SectionObjectives
                version={version}
                objectives={objectives}
                studyId={studyId}
                readOnly={readOnly}
              />
            )}
            {active === "population" && (
              <SectionPopulation version={version} studyId={studyId} readOnly={readOnly} />
            )}
            {active === "design" && (
              <SectionDesign version={version} studyId={studyId} readOnly={readOnly} />
            )}
            {active === "variables" && (
              <SectionVariables
                versionId={version.id}
                studyId={studyId}
                variables={variables}
                onChange={setVariables}
                readOnly={readOnly}
              />
            )}
            {active === "variables" && <ConceptualFramework version={version} studyId={studyId} readOnly={readOnly} variables={variables} />}
            {active === "statistics" && (
              <SectionStatistics version={version} studyId={studyId} readOnly={readOnly} />
            )}
            {active === "sample_size" && (
              <SectionSampleSize version={version} studyId={studyId} readOnly={readOnly} />
            )}
            {active === "data_collection" && (
              <SectionDataCollection version={version} studyId={studyId} readOnly={readOnly} />
            )}
            {active === "ethics" && (
              <SectionEthics version={version} studyId={studyId} readOnly={readOnly} rememberedEthics={rememberedEthics} />
            )}
            {active === "document" && (
              <div className="flex flex-col gap-4">
                <h2 className="text-lg font-semibold text-navy">Protocol document</h2>
                <FrontMatterForm version={version} studyId={studyId} readOnly={readOnly} variables={variables} />
                <AppendixForms version={version} studyId={studyId} readOnly={readOnly} />
                <ProtocolDocumentCard studyId={studyId} versionId={version.id} readOnly={readOnly} doc={protocolDocument} />
              </div>
            )}
            <div className="mt-6 flex justify-between border-t border-line pt-4">
              <button
                type="button"
                disabled={activeIndex <= 0}
                onClick={() => setActive(STEPS[activeIndex - 1])}
                className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-navy/85 hover:bg-navy/5 disabled:invisible"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={activeIndex >= STEPS.length - 1}
                onClick={() => setActive(STEPS[activeIndex + 1])}
                className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-navy/85 hover:bg-navy/5 disabled:invisible"
              >
                Next section
              </button>
            </div>
          </div>

          <aside className="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
            <QualityPanel snapshot={snapshot} onNavigate={setActive} />
            <DataDictionaryPreview variables={variables} />
          </aside>
        </ProtocolLiveContext.Provider>
      </div>
    </main>
  );
}
