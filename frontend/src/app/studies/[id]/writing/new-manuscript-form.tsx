"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { isReportTemplate, TEMPLATES, templateForStudy, type TemplateId } from "@/lib/writing/templates";
import { HEADING_BLOCKS, TENSE_NOTE, reportsResults, type FillPlanItem } from "@/lib/writing/protocol-template";
import { createManuscript } from "./actions";
import { WordImport } from "./word-import";
import { Hint } from "@/components/ds/hint";

const field = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";

export function NewManuscriptForm({
  studyId,
  defaultTemplate = "original_article",
  defaultTitle = "",
  studyDesign = null,
  protocolStatus = null,
  protocolFill = null,
  protocolVersion = null,
  reportBasis = null,
}: {
  studyId: string;
  /** Chosen from the study's protocol (design and status); the person can pick any other. */
  defaultTemplate?: TemplateId;
  defaultTitle?: string;
  studyDesign?: string | null;
  protocolStatus?: string | null;
  /** For each template, the headings the study's protocol can fill. Null when the study has no protocol. */
  protocolFill?: Record<TemplateId, FillPlanItem[]> | null;
  protocolVersion?: number | null;
  /** The protocol a dissertation or report is written from, and whether it is marked REC-approved. */
  reportBasis?: { version: number; basis: "approved" | "registered" | "draft" } | null;
}) {
  const router = useRouter();
  const [template, setTemplate] = useState<TemplateId>(defaultTemplate);
  const [title, setTitle] = useState(defaultTitle.slice(0, 200));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // On by default whenever the study has a protocol.
  const [fromProtocol, setFromProtocol] = useState(!!protocolFill);
  const fill = protocolFill?.[template] ?? [];
  const useProtocol = fromProtocol && fill.length > 0;
  // Whether this template has any heading that can take protocol text at all (a case report or a blank page has none).
  const takesProtocol = Object.keys(HEADING_BLOCKS[template] ?? {}).length > 0;
  const chosen = TEMPLATES.find((t) => t.id === template)!;
  // The template for writing up results with this design, shown even while the protocol is a draft.
  const writeUpTemplate = studyDesign ? templateForStudy(studyDesign, "registered") : null;
  const recommended = new Set<TemplateId>([defaultTemplate, ...(writeUpTemplate ? [writeUpTemplate] : [])]);
  const writeUpName = writeUpTemplate ? TEMPLATES.find((t) => t.id === writeUpTemplate)!.name : null;

  const create = () => start(async () => {
    setError(null);
    const r = await createManuscript(studyId, template, title, "apa", { fromProtocol: useProtocol });
    if (r.error || !r.id) { setError(r.error ?? "Could not create the manuscript."); return; }
    router.push(`/studies/${studyId}/writing/${r.id}`);
  });

  return (
    <section aria-labelledby="new-ms" className="rounded-md border border-line bg-white p-4">
      <h2 id="new-ms" className="text-sm font-semibold text-navy">New manuscript</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="ms-template" className="text-xs font-medium text-navy">Template</label>
          <select id="ms-template" className={`${field} mt-1`} value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)}>
            {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}{recommended.has(t.id) && (studyDesign || protocolStatus) ? " (suggested)" : ""}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ms-title" className="text-xs font-medium text-navy">Title</label>
          <input id="ms-title" className={`${field} mt-1`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && title.trim() && create()} placeholder="Working title" />
        </div>
      </div>
      {(studyDesign || protocolStatus) && (
        <p className="mt-2 text-xs text-teal-ink">
          From your protocol{studyDesign ? ` (${studyDesign})` : " (no study design chosen yet)"}:{" "}
          {protocolStatus === "registered"
            ? `write up with ${writeUpName ?? TEMPLATES.find((t) => t.id === defaultTemplate)!.name}.`
            : defaultTemplate === "research_proposal" && writeUpName && writeUpTemplate !== "research_proposal"
              ? `Research proposal while the protocol is a draft; ${writeUpName} when you write up results.`
              : `${TEMPLATES.find((t) => t.id === defaultTemplate)!.name}.`}
        </p>
      )}
      {isReportTemplate(template) && reportBasis && (
        <p className={`mt-2 text-xs ${reportBasis.basis === "approved" ? "text-teal-ink" : "text-amber-800"}`}>
          {reportBasis.basis === "approved"
            ? `Written from protocol version ${reportBasis.version}, the version marked REC-approved.`
            : reportBasis.basis === "registered"
              ? `Written from protocol version ${reportBasis.version}, the newest locked version. No version is marked REC-approved yet; mark it on the Protocol tab when approval comes.`
              : `Written from the protocol draft (version ${reportBasis.version}): no version is locked or marked REC-approved yet.`}
        </p>
      )}
      <Hint className="mt-2" label="About this template">
        <p>{chosen.description}{chosen.guideline ? ` ${chosen.guideline}` : ""} Templates add headings only, never sample text.</p>
      </Hint>
      {protocolFill && (
        <div className="mt-3 rounded-md border border-line bg-soft/30 p-3">
          <label className="flex items-start gap-2 text-sm text-navy">
            <input type="checkbox" className="mt-0.5" checked={useProtocol} disabled={!fill.length} onChange={(e) => setFromProtocol(e.target.checked)} aria-describedby="ms-protocol-help" />
            <span>Start with text from my protocol{(isReportTemplate(template) && reportBasis ? reportBasis.version : protocolVersion) ? ` (version ${isReportTemplate(template) && reportBasis ? reportBasis.version : protocolVersion})` : ""}</span>
          </label>
          <div id="ms-protocol-help" className="mt-1 pl-6 text-xs text-navy/65">
            {!fill.length ? (
              <p>
                {takesProtocol
                  ? "Your protocol has nothing yet for the headings of this template, so it starts with headings only."
                  : `The ${chosen.name.toLowerCase()} template has no headings that take protocol text, so it starts with headings only.`}
                {template === defaultTemplate && studyDesign ? ` It was suggested because your protocol's study design is "${studyDesign}". If that is not your design, change it on the Protocol tab.` : ""}
              </p>
            ) : (
              <>
                <p>{fromProtocol ? "These headings will start with your protocol text" : "If ticked, these headings would start with your protocol text"}, linked so it can be updated from the protocol or unlinked. Other headings stay empty.</p>
                <ul className="mt-1 list-disc pl-4">
                  {fill.map((f) => <li key={f.heading}><span className="font-medium text-navy">{f.heading}</span>: {f.blocks.join(", ")}</li>)}
                </ul>
                {fromProtocol && reportsResults(template) && <p role="note" className="mt-2 rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-amber-900">{TENSE_NOTE}</p>}
              </>
            )}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <button type="button" disabled={pending || !title.trim()} onClick={create} className="mt-3 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">
        {pending ? "Creating..." : "Create and open"}
      </button>
      <WordImport studyId={studyId} />
    </section>
  );
}
