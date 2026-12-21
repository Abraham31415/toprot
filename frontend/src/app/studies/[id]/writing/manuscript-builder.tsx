"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Hint } from "@/components/ds";
import { TEMPLATES, type TemplateId } from "@/lib/writing/templates";
import { createManuscriptFromReport, setCaseConsent, type CutResult } from "./actions";

const field = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy";
const ARTICLE_TEMPLATES = TEMPLATES.filter((t) => !["blank", "protocol", "literature_review", "thesis", "dissertation", "review_report", "study_report", "research_proposal"].includes(t.id));

/** Manuscript from the report (plan PR 44): cut a journal article from the dissertation, review report or study report. */
export function CutFromReport({ studyId, reports, defaultTemplate, defaultTitle }: {
  studyId: string; reports: { id: string; title: string }[]; defaultTemplate: TemplateId; defaultTitle: string;
}) {
  const [source, setSource] = useState(reports[0]?.id ?? "");
  const [template, setTemplate] = useState<TemplateId>(ARTICLE_TEMPLATES.some((t) => t.id === defaultTemplate) ? defaultTemplate : "original_article");
  const [title, setTitle] = useState(defaultTitle.slice(0, 200));
  const [result, setResult] = useState<CutResult | null>(null);
  const [pending, start] = useTransition();
  const go = () => start(async () => { setResult(await createManuscriptFromReport(studyId, source, template, title)); });

  return (
    <section aria-labelledby="cut-h" className="rounded-md border border-line bg-white p-4">
      <h2 id="cut-h" className="text-sm font-semibold text-navy">Manuscript from your report</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-navy">From
          <select className={`${field} mt-1`} value={source} onChange={(e) => setSource(e.target.value)}>
            {reports.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-navy">Article template
          <select className={`${field} mt-1`} value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)}>
            {ARTICLE_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-navy">Title
          <input className={`${field} mt-1`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
      <button type="button" disabled={pending || !source || !title.trim()} onClick={go} className="mt-3 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{pending ? "Copying chapters..." : "Create the manuscript"}</button>
      {result?.error && <p role="alert" className="mt-2 text-sm text-red-700">{result.error}</p>}
      {result?.id && !result.error && (
        <div role="status" className="mt-3 rounded-md border border-line bg-soft/30 p-3 text-sm">
          <p className="font-medium text-navy">{result.total?.toLocaleString("en-GB")} words{result.target ? ` against a target of about ${result.target}` : ""}.</p>
          <ul className="mt-1 text-xs text-navy/70">{result.parts?.map((p) => <li key={p.title}>{p.title}: {p.words.toLocaleString("en-GB")} words</li>)}</ul>
          {!!result.leftOut?.length && <p className="mt-1 text-xs text-navy/70">Left out: {result.leftOut.join(", ")}.</p>}
          <Link href={`/studies/${studyId}/writing/${result.id}`} className="mt-2 inline-block font-medium text-cobalt underline">Open the manuscript</Link>
        </div>
      )}
      <Hint className="mt-3">
        <p>Each main heading of the article takes the matching chapter of your report: its text, subheadings, citations, and linked tables and figures, which stay linked. Headings with no matching chapter stay empty for you to write. Your report is not changed.</p>
        <p>Then shorten each part to the journal&apos;s limits: choose the target journal in the editor to check its word limits and required sections.</p>
      </Hint>
    </section>
  );
}

/** The case report consent checkbox (plan PR 44). A record for the author, never a lock. */
export function CaseConsent({ studyId, confirmedAt, canWrite }: { studyId: string; confirmedAt: string | null; canWrite: boolean }) {
  const [at, setAt] = useState(confirmedAt);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section aria-labelledby="consent-h" className={`rounded-md border p-4 ${at ? "border-line bg-white" : "border-amber-300 bg-amber-50"}`}>
      <h2 id="consent-h" className="text-sm font-semibold text-navy">Patient consent</h2>
      <label className="mt-2 flex items-start gap-2 text-sm text-navy">
        <input type="checkbox" className="mt-0.5" checked={!!at} disabled={!canWrite || pending} onChange={(e) => start(async () => { setError(null); const r = await setCaseConsent(studyId, e.target.checked); if (r.error) setError(r.error); else setAt(r.at ?? null); })} />
        <span>The patient, or a parent or guardian, gave written consent for this case to be published.</span>
      </label>
      {at && <p className="mt-1 pl-6 text-xs text-navy/60">Recorded on {new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.</p>}
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      <Hint className="mt-2">Most journals will not publish a case report without written consent, and many ask for the signed form. Keep it on file; you can store it in this project&apos;s Documents.</Hint>
    </section>
  );
}
