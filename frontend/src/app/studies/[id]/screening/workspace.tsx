"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Download, FileText, Sparkles, Trash2 } from "lucide-react";
import { PdfBeside, WithPdf, type PdfView } from "@/components/review/pdf-beside";
import type { FullTextSuggestion } from "@/lib/review/fulltext-suggest";
import type { StudyPdf } from "@/lib/review/pdf-passages";
import { getReviewTable } from "@/app/studies/[id]/certainty/actions";
import { FULL_TEXT_REASONS, prismaCounts, prismaSvg, reviewSetOf, searchStrategyText, type FullText, type TitleAbstract } from "@/lib/review/prisma";
import { toCsv } from "@/lib/builders/instruments";
import { ACCEPT_AS, SUGGEST_BATCH, type Criterion, type Suggestion } from "@/lib/review/suggest";
import { deleteSearch, logSearch, saveReviewCollections, saveReviewSettings, setScreening, updateSearch, type Decision, type SearchInput } from "./actions";
import { Hint } from "@/components/ds/hint";
import { suggestFullText, suggestScreening } from "./ai-actions";
import { AiButton } from "@/components/ai";
import { retryWhenBusy } from "@/lib/ai/pacing";
import { kappaWords, methodsSentence, type PairAgreement, type Stage } from "@/lib/review/dual";
import { castVote, resolveScreening, setDualScreening, type ShownVote, type VoteResult } from "./dual-actions";
import { screeningRecords } from "./import-actions";
import { FileImport } from "./file-import";
import { TrialRegisterSearch } from "./trial-register";
import { setCollectionOtherMethods, setReportLink } from "./study-actions";
import { SCREEN_DETAIL_MAX, type ScreenDetail, type ScreenRef } from "@/lib/review/screen-ref";
import { More } from "@/components/ds/more";

export type { ScreenRef };
export type LoggedSearch = { id: string; source: string; kind: "database" | "register" | "other"; query: string; filters: string; searchedOn: string; resultsCount: number | null; recordsIdentified: number | null; note: string };
type Settings = { duplicates: number; automation: number; other: number };
export type DualRecord = { state: "waiting" | "agreed" | "conflict" | "resolved"; mine: string | null; votes: ShownVote[] };
/** Dual screening as the signed-in reviewer sees it. Keys of records are "<reference id>:<stage>". */
export type DualData = { on: boolean; records: Record<string, DualRecord>; names: Record<string, string>; agreement: Record<Stage, PairAgreement[]> };

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
const field = "w-full rounded-md border border-navy/25 bg-white px-2.5 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const KIND_LABEL = { database: "Database", register: "Register", other: "Other source" } as const;
const NONE: Decision = { titleAbstract: null, fullText: null, reason: "" };
/** Records listed per page in Screening. */
const PAGE = 50;

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "review";

export function ScreeningWorkspace({ studyId, studyTitle, canWrite, references, collections, reviewCollections: initialReview = [], searches: initialSearches, decisions: initialDecisions, settings: initialSettings, criteria = [], suggestions = {}, dual = null, userId = "", otherCollections = null, links: initialLinks = {}, includedLabels = {}, pdfs = {}, ftSuggestions = {} }: {
  studyId: string; studyTitle: string; canWrite: boolean; references: ScreenRef[]; collections: { id: string; name: string }[]; reviewCollections?: string[];
  searches: LoggedSearch[]; decisions: Record<string, Decision>; settings: Settings; criteria?: Criterion[]; suggestions?: Record<string, Suggestion>;
  dual?: DualData | null; userId?: string;
  /** Collections found by other methods; null before the database update that adds the flag. */
  otherCollections?: string[] | null;
  /** Extra reports and the main report of their study. */
  links?: Record<string, string>;
  /** "Author year: title" of the records included at full text when the page loaded. */
  includedLabels?: Record<string, string>;
  /** The PDF linked to each record, for reading it beside the full-text decision. */
  pdfs?: Record<string, StudyPdf>;
  /** The signed-in person's AI suggestions at full text. */
  ftSuggestions?: Record<string, FullTextSuggestion>;
}) {
  const [tab, setTab] = useState<"searches" | "screening" | "prisma">(initialSearches.length ? "screening" : "searches");
  const [searches, setSearches] = useState(initialSearches);
  const [decisions, setDecisions] = useState(initialDecisions);
  const [settings, setSettings] = useState(initialSettings);
  // The collections the review screens; none means all of the project's references.
  const [inReview, setInReview] = useState(initialReview);
  const [others, setOthers] = useState(otherCollections);
  const [links, setLinks] = useState(initialLinks);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const reviewSet = useMemo(() => reviewSetOf(references, inReview), [references, inReview]);
  const setIds = useMemo(() => new Set(reviewSet.map((r) => r.id)), [reviewSet]);
  const counts = useMemo(() => {
    const otherSet = new Set(others ?? []);
    const otherIds = new Set(reviewSet.filter((r) => r.collectionId && otherSet.has(r.collectionId)).map((r) => r.id));
    return prismaCounts(
      searches, Object.entries(decisions).filter(([id]) => setIds.has(id)).map(([referenceId, d]) => ({ referenceId, ...d })),
      { duplicates: settings.duplicates, automation: settings.automation, other: settings.other }, reviewSet.length,
      { otherIds, otherSetSize: otherIds.size, links },
    );
  }, [searches, decisions, settings, setIds, reviewSet, others, links]);

  const fail = (text: string) => setMessage({ ok: false, text });

  return (
    <div className="mt-6">
      <div role="tablist" aria-label="Review steps" className="flex flex-wrap gap-2">
        {([["searches", `1. Searches (${searches.length})`], ["screening", "2. Screening"], ["prisma", "3. PRISMA flow diagram"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-md border px-4 py-2 text-sm font-medium ${tab === k ? "border-cobalt bg-cobalt text-white" : "border-navy/25 bg-white text-navy hover:border-cobalt"}`}>{l}</button>
        ))}
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-md px-3 py-2 text-sm ${message.ok ? "bg-soft text-navy" : "border border-red-200 bg-red-50 text-red-800"}`}>{message.text}</p>}
      {!canWrite && <p className="mt-3 text-sm text-navy/60">You can read this review. Only the project owner and editors can change it.</p>}

      {tab === "searches" && <Searches studyId={studyId} studyTitle={studyTitle} canWrite={canWrite} searches={searches} setSearches={setSearches} onError={fail} onDone={(t) => setMessage({ ok: true, text: t })}
        onRemoved={(r) => setSettings((x) => ({ ...x, duplicates: x.duplicates + r.duplicates, other: x.other + r.other }))} />}

      {tab === "screening" && (
        <Screening studyId={studyId} canWrite={canWrite} refs={reviewSet} decisions={decisions} setDecisions={setDecisions} onError={fail}
          collections={collections} inReview={inReview} references={references} criteria={criteria} initialSuggestions={suggestions} dual={dual} userId={userId}
          others={others} links={links} includedLabels={includedLabels} pdfs={pdfs} initialFt={ftSuggestions}
          onOthersChange={(id, on) => {
            const prev = others;
            setOthers((o) => (o ? (on ? [...o, id] : o.filter((x) => x !== id)) : o));
            start(async () => { const r = await setCollectionOtherMethods(studyId, id, on); if (!r.ok) { setOthers(prev); fail(r.error); } });
          }}
          onLinkChange={async (id, main) => {
            const prev = links;
            setLinks((l) => { const n = { ...l }; if (main) n[id] = main; else delete n[id]; return n; });
            const r = await setReportLink(studyId, id, main);
            if (!r.ok) { setLinks(prev); fail(r.error); }
          }}
          onReviewChange={(next) => {
            const prev = inReview;
            setInReview(next);
            if (canWrite) start(async () => { const r = await saveReviewCollections(studyId, next); if (!r.ok) { setInReview(prev); fail(r.error); } });
          }} />
      )}

      {tab === "prisma" && (
        <section className="mt-4">
          {counts.warnings.length > 0 && (
            <div role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Before you report this diagram:</p>
              <ul className="mt-1 list-disc pl-5">{counts.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          <form className="mt-4 rounded-md border border-line bg-white p-4" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveReviewSettings(studyId, settings); if (r.ok) setMessage({ ok: true, text: "Saved." }); else fail(r.error); }); }}>
            <p className="text-sm font-medium text-navy">Records removed before screening</p>
            <p className="mt-0.5 text-xs text-navy/60">Enter these from your own records, for example the duplicates your reference manager removed.</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {([["duplicates", "Duplicates removed"], ["automation", "Marked ineligible by automation tools"], ["other", "Removed for other reasons"]] as const).map(([k, l]) => (
                <div key={k}><label htmlFor={`rm-${k}`} className="block text-xs text-navy/70">{l}</label>
                  <input id={`rm-${k}`} type="number" min={0} inputMode="numeric" disabled={!canWrite} className={field} value={settings[k]} onChange={(e) => setSettings((s) => ({ ...s, [k]: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }))} /></div>
              ))}
            </div>
            {canWrite && <button type="submit" disabled={pending} className="mt-3 rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">Save</button>}
          </form>
          <div className="mt-4 flex flex-wrap gap-2">
            <More label="Download" buttonClassName={btn} className="gap-2">
              <button type="button" className={btn} onClick={() => download(`${fileSafe(studyTitle)}_PRISMA_flow.svg`, new Blob([prismaSvg(counts)], { type: "image/svg+xml" }))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> SVG</button>
              <button type="button" className={btn} onClick={() => void pngFromSvg(prismaSvg(counts)).then((b) => b && download(`${fileSafe(studyTitle)}_PRISMA_flow.png`, b))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> PNG (for Word)</button>
              <button type="button" className={btn} disabled={pending} onClick={() => start(async () => {
                const r = await getReviewTable(studyId, "excluded");
                if (!r.table) { setMessage({ ok: false, text: r.error ?? "Could not build the list." }); return; }
                download(`${fileSafe(studyTitle)}_excluded_full_text.csv`, new Blob([toCsv(r.table.columns, r.table.rows.map((x) => x.map((c) => (c === null ? "" : String(c)))))], { type: "text/csv;charset=utf-8" }));
              })}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Excluded at full text, with reasons (CSV)</button>
            </More>
          </div>
          <div className="mt-3 overflow-x-auto rounded-md border border-line bg-white p-3" dangerouslySetInnerHTML={{ __html: prismaSvg(counts) }} />
          <Hint className="mt-2" label="About this diagram"><p>Layout after the PRISMA 2020 flow diagram for new systematic reviews (Page MJ et al. BMJ 2021;372:n71). Records marked Maybe are not counted until you decide them.</p></Hint>
        </section>
      )}
    </div>
  );
}

async function pngFromSvg(svg: string): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("image")); img.src = url; });
    const scale = 2, canvas = document.createElement("canvas");
    canvas.width = img.width * scale; canvas.height = img.height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
    return await new Promise((ok) => canvas.toBlob((b) => ok(b), "image/png"));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

// ---- Searches ----

function Searches({ studyId, studyTitle, canWrite, searches, setSearches, onError, onDone, onRemoved }: {
  studyId: string; studyTitle: string; canWrite: boolean; searches: LoggedSearch[]; setSearches: (f: (s: LoggedSearch[]) => LoggedSearch[]) => void; onError: (t: string) => void; onDone: (t: string) => void;
  onRemoved: (r: { duplicates: number; other: number }) => void;
}) {
  const blank: SearchInput = { source: "", kind: "database", query: "", filters: "", searchedOn: new Date().toISOString().slice(0, 10), resultsCount: null, note: "" };
  const [form, setForm] = useState<SearchInput>(blank);
  const [pending, start] = useTransition();

  const add = () => start(async () => {
    const r = await logSearch(studyId, { ...form, recordsIdentified: form.resultsCount ?? null });
    if (!r.ok) { onError(r.error); return; }
    setSearches((s) => [...s, { id: r.id, source: form.source.trim(), kind: form.kind ?? "database", query: form.query.trim(), filters: form.filters ?? "", searchedOn: form.searchedOn!, resultsCount: form.resultsCount ?? null, recordsIdentified: form.resultsCount ?? null, note: form.note ?? "" }]);
    setForm(blank); onDone("Search logged.");
  });
  const saveIdentified = (s: LoggedSearch, v: number | null) => start(async () => {
    const r = await updateSearch(studyId, s.id, { ...s, recordsIdentified: v });
    if (!r.ok) { onError(r.error); return; }
    setSearches((all) => all.map((x) => (x.id === s.id ? { ...x, recordsIdentified: v } : x)));
  });
  const remove = (s: LoggedSearch) => start(async () => {
    const r = await deleteSearch(studyId, s.id);
    if (!r.ok) { onError(r.error); return; }
    setSearches((all) => all.filter((x) => x.id !== s.id));
  });

  return (
    <section className="mt-4">
      <Hint label="Logging searches">Searches run in the <Link href={`/literature?study=${studyId}`} className="text-cobalt underline">Literature Explorer</Link> can be logged with &quot;Log this search&quot; under the results. Add searches in other databases here.</Hint>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={!searches.length} onClick={() => download(`${fileSafe(studyTitle)}_search_strategy.txt`, new Blob([searchStrategyText(searches)], { type: "text/plain;charset=utf-8" }))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Search strategy (text, for an appendix)</button>
        <button type="button" className={btn} disabled={!searches.length} onClick={() => download(`${fileSafe(studyTitle)}_searches.csv`, new Blob([toCsv(["Date", "Source", "Type", "Query", "Limits", "Records found", "Records identified", "Note"], searches.map((s) => [s.searchedOn, s.source, KIND_LABEL[s.kind], s.query, s.filters, s.resultsCount == null ? "" : String(s.resultsCount), s.recordsIdentified == null ? "" : String(s.recordsIdentified), s.note]))], { type: "text/csv;charset=utf-8" }))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
      </div>
      {searches.length === 0 ? <p className="mt-4 rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">No searches logged yet.</p> : (
        <ol className="mt-4 space-y-3">
          {searches.map((s, i) => (
            <li key={s.id} className="rounded-md border border-line bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm font-medium text-navy">{i + 1}. {s.source} <span className="font-normal text-navy/60">· {KIND_LABEL[s.kind]} · {s.searchedOn}</span></p>
                {canWrite && <button type="button" aria-label={`Delete search ${i + 1}`} disabled={pending} onClick={() => { if (window.confirm("Delete this logged search?")) remove(s); }} className="rounded p-1 text-navy/50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>}
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words rounded bg-paper p-2 font-mono text-xs text-navy/85">{s.query}</p>
              {s.filters && <p className="mt-1 text-xs text-navy/70">Limits: {s.filters}</p>}
              <div className="mt-2 flex flex-wrap items-end gap-4 text-xs text-navy/75">
                <span>Records found: {s.resultsCount == null ? "not recorded" : s.resultsCount.toLocaleString("en-GB")}</span>
                <label className="flex items-center gap-1.5">Records identified for PRISMA:
                  <input type="number" min={0} disabled={!canWrite || pending} defaultValue={s.recordsIdentified ?? ""} onBlur={(e) => { const v = e.target.value === "" ? null : Math.max(0, Math.trunc(Number(e.target.value))); if (v !== s.recordsIdentified) saveIdentified(s, v); }} className="w-28 rounded border border-navy/25 px-2 py-0.5" />
                </label>
              </div>
              {s.note && <p className="mt-1 text-xs text-navy/65">Note: {s.note}</p>}
            </li>
          ))}
        </ol>
      )}
      {canWrite && (
        <form className="mt-5 rounded-md border border-line bg-white p-4" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <p className="text-sm font-medium text-navy">Add a search run elsewhere</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="s-source" className="block text-xs text-navy/70">Database or source</label><input id="s-source" className={field} maxLength={80} placeholder="e.g. African Journals Online" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></div>
            <div><label htmlFor="s-kind" className="block text-xs text-navy/70">Type</label><select id="s-kind" className={field} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as SearchInput["kind"] })}><option value="database">Database</option><option value="register">Register (e.g. a trials registry)</option><option value="other">Other (citation searching, websites)</option></select></div>
            <div><label htmlFor="s-date" className="block text-xs text-navy/70">Date searched</label><input id="s-date" type="date" className={field} value={form.searchedOn} onChange={(e) => setForm({ ...form, searchedOn: e.target.value })} /></div>
          </div>
          <label htmlFor="s-query" className="mt-3 block text-xs text-navy/70">Search exactly as run</label>
          <textarea id="s-query" rows={3} maxLength={4000} className={`${field} font-mono`} value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} />
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2"><label htmlFor="s-limits" className="block text-xs text-navy/70">Limits (years, language, study type)</label><input id="s-limits" className={field} maxLength={1000} value={form.filters} onChange={(e) => setForm({ ...form, filters: e.target.value })} /></div>
            <div><label htmlFor="s-count" className="block text-xs text-navy/70">Records found</label><input id="s-count" type="number" min={0} className={field} value={form.resultsCount ?? ""} onChange={(e) => setForm({ ...form, resultsCount: e.target.value === "" ? null : Math.max(0, Math.trunc(Number(e.target.value))) })} /></div>
          </div>
          <label htmlFor="s-note" className="mt-3 block text-xs text-navy/70">Note (optional)</label>
          <input id="s-note" className={field} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <button type="submit" disabled={pending || !form.source.trim() || !form.query.trim()} className="mt-3 rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">Log search</button>
        </form>
      )}
      {canWrite && <TrialRegisterSearch studyId={studyId} onError={onError} onDone={(r, text) => { setSearches((all) => [...all, r.search]); onRemoved(r); onDone(text); }} />}
      {canWrite && <FileImport studyId={studyId} onError={onError} onDone={(r, text) => { setSearches((all) => [...all, r.search]); onRemoved(r); onDone(text); }} />}
    </section>
  );
}

// ---- Screening ----

/** Which collections the review screens. None ticked: every reference in the project. */
function ReviewSetPicker({ canWrite, collections, inReview, references, setSize, onChange, others, onOthersChange }: {
  canWrite: boolean; collections: { id: string; name: string }[]; inReview: string[]; references: ScreenRef[]; setSize: number; onChange: (ids: string[]) => void;
  others: string[] | null; onOthersChange: (id: string, on: boolean) => void;
}) {
  const sizes = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of references) if (r.collectionId) m.set(r.collectionId, (m.get(r.collectionId) ?? 0) + 1);
    return m;
  }, [references]);
  const chosen = collections.filter((c) => inReview.includes(c.id));
  const summary = !chosen.length ? `All references in the project (${references.length})`
    : chosen.length === 1 ? `Collection: ${chosen[0].name} (${setSize})` : `${chosen.length} collections (${setSize} records)`;
  const toggle = (id: string, on: boolean) => onChange(on ? [...inReview, id] : inReview.filter((x) => x !== id));
  return (
    <div className="relative">
      <span id="sc-set-label" className="block text-xs text-navy/70">Records to screen</span>
      <details className="group">
        <summary aria-labelledby="sc-set-label sc-set-value" className={`${field} flex cursor-pointer list-none items-center gap-2 pr-8 [&::-webkit-details-marker]:hidden`}>
          <span id="sc-set-value" className="truncate">{summary}</span>
        </summary>
        <div className="absolute z-10 mt-1 w-80 max-w-[90vw] rounded-md border border-line bg-white p-3 shadow-lg">
          {collections.length === 0 ? (
            <p className="text-sm text-navy/70">This project has no collections, so every reference is screened.</p>
          ) : (
            <fieldset disabled={!canWrite}>
              <legend className="text-xs text-navy/70">Collections in the review</legend>
              <ul className="mt-1 max-h-64 space-y-1 overflow-y-auto">
                {collections.map((c) => (
                  <li key={c.id}><label className="flex items-start gap-2 text-sm text-navy">
                    <input type="checkbox" className="mt-1" checked={inReview.includes(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
                    <span>{c.name} <span className="text-navy/55">({sizes.get(c.id) ?? 0})</span></span>
                  </label>
                  {others && (inReview.includes(c.id) || !inReview.length) && (
                    <label className="ml-6 flex items-center gap-1.5 text-xs text-navy/70">
                      <input type="checkbox" checked={others.includes(c.id)} onChange={(e) => onOthersChange(c.id, e.target.checked)} /> Found by other methods
                    </label>
                  )}</li>
                ))}
              </ul>
              {chosen.length > 0 && <button type="button" className={`${btn} mt-2`} onClick={() => onChange([])}>Screen all references instead</button>}
              {others && <Hint label="Found by other methods" className="mt-2">Tick this for a collection of records found by citation searching, websites or organisations. The PRISMA diagram counts them in its second column. Log those searches as &quot;Other source&quot;.</Hint>}
            </fieldset>
          )}
        </div>
      </details>
    </div>
  );
}

type Show = "todo" | "include" | "maybe" | "exclude" | "not_retrieved" | "all" | "mine" | "conflict" | "settled";

function Screening({ studyId, canWrite, refs, decisions, setDecisions, onError, collections, inReview, references, onReviewChange, criteria, initialSuggestions, dual, userId, others, onOthersChange, links, includedLabels, onLinkChange, pdfs, initialFt }: {
  studyId: string; canWrite: boolean; refs: ScreenRef[]; decisions: Record<string, Decision>; setDecisions: (f: (d: Record<string, Decision>) => Record<string, Decision>) => void;
  onError: (t: string) => void; collections: { id: string; name: string }[]; inReview: string[]; references: ScreenRef[]; onReviewChange: (ids: string[]) => void;
  criteria: Criterion[]; initialSuggestions: Record<string, Suggestion>; dual: DualData | null; userId: string;
  others: string[] | null; onOthersChange: (id: string, on: boolean) => void; links: Record<string, string>; includedLabels: Record<string, string>;
  onLinkChange: (id: string, main: string | null) => Promise<void>;
  pdfs: Record<string, StudyPdf>; initialFt: Record<string, FullTextSuggestion>;
}) {
  const [stage, setStage] = useState<"ta" | "ft">("ta");
  // ---- Full text: the study's PDF beside the decision, and AI suggestions read from it. ----
  const [ft, setFt] = useState(initialFt);
  const [ftBusy, setFtBusy] = useState<string | null>(null);
  const [pdfView, setPdfView] = useState<PdfView | null>(null);
  const suggestFt = async (id: string) => {
    setFtBusy(id);
    try {
      const r = await suggestFullText(studyId, id, crypto.randomUUID());
      if (!r.ok) { onError(r.error); return; }
      setFt((x) => ({ ...x, [id]: r.suggestion }));
      setPdfView({ pdf: r.pdf, page: r.suggestion.page ?? 1, quote: r.suggestion.quote });
    } catch { onError("The suggestion could not be made. Try again."); } finally { setFtBusy(null); }
  };
  const [show, setShow] = useState<Show>("todo");
  const [dualOn, setDualOn] = useState(!!dual?.on);
  const [records, setRecords] = useState<Record<string, DualRecord>>(dual?.records ?? {});
  // The reason form is for the reviewer's own exclusion, or for a final decision that resolves a disagreement.
  const [reasonMode, setReasonMode] = useState<"own" | "final">("own");
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState(initialSuggestions);
  const [run, setRun] = useState<{ done: number; total: number; credits: number; active: boolean; waiting?: boolean } | null>(null);
  const stop = useRef(false);

  const decide = async (id: string, next: Decision) => {
    const prev = decisions[id] ?? NONE;
    setDecisions((d) => ({ ...d, [id]: next }));
    setBusy(id);
    const r = await setScreening(studyId, id, next);
    setBusy(null);
    if (!r.ok) { setDecisions((d) => ({ ...d, [id]: prev })); onError(r.error); return; }
    setDecisions((d) => ({ ...d, [id]: r.decision }));
  };

  const d = (id: string) => decisions[id] ?? NONE;
  const stageKey: Stage = stage === "ta" ? "title_abstract" : "full_text";
  const finalOf = (id: string) => (stage === "ta" ? d(id).titleAbstract : d(id).fullText);
  // A record with no votes but a final decision was decided before dual screening was switched on, so that decision stands.
  const rec = (id: string): DualRecord => records[`${id}:${stageKey}`] ?? { state: finalOf(id) ? "resolved" : "waiting", mine: null, votes: [] };
  const applyVote = (id: string, r: VoteResult) => {
    if (!r.ok) { onError(r.error); return; }
    setRecords((m) => ({ ...m, [`${id}:${stageKey}`]: { state: r.state, mine: r.mine, votes: r.votes } }));
    setDecisions((x) => ({ ...x, [id]: r.final }));
  };
  const vote = async (id: string, decision: string | null, why = "") => {
    setBusy(id);
    const r = await castVote(studyId, id, stageKey, decision, why);
    setBusy(null);
    applyVote(id, r);
  };
  const resolve = async (id: string, decision: string | null, why = "") => {
    setBusy(id);
    const r = await resolveScreening(studyId, id, stageKey, decision, why);
    setBusy(null);
    applyVote(id, r);
  };
  const toggleDual = async (on: boolean) => {
    setDualOn(on); setShow("todo");
    const r = await setDualScreening(studyId, on);
    if (!r.ok) { setDualOn(!on); onError(r.error); }
  };
  const dualStatus = (id: string): Show => {
    const r = rec(id);
    if (r.state === "conflict") return "conflict";
    if (r.state === "agreed" || r.state === "resolved") return "settled";
    return r.mine === null ? "todo" : "mine";
  };
  const pool = stage === "ta" ? refs : refs.filter((r) => d(r.id).titleAbstract === "include");
  const status = (id: string): string => {
    if (dualOn) return dualStatus(id);
    const x = d(id);
    if (stage === "ta") return x.titleAbstract ?? "todo";
    return x.fullText ?? "todo";
  };
  const shown = show === "all" ? pool : pool.filter((r) => status(r.id) === show);
  // Records are listed a page at a time and their details (title, abstract) fetched for the records on screen only, so a review of
  // tens of thousands of records opens quickly. A new stage or filter starts again at the first page.
  const view = `${stage}:${show}:${dualOn}`;
  const [paging, setPaging] = useState({ view, n: PAGE });
  const visible = paging.view === view ? paging.n : PAGE;
  const onScreen = shown.slice(0, visible);
  const [details, setDetails] = useState<Record<string, ScreenDetail>>({});
  const [detailError, setDetailError] = useState(false);
  const missingKey = onScreen.filter((r) => !details[r.id]).map((r) => r.id).join(",");
  useEffect(() => {
    if (!missingKey) return;
    let live = true;
    const ids = missingKey.split(",");
    void (async () => {
      for (let i = 0; i < ids.length && live; i += SCREEN_DETAIL_MAX) {
        const r = await screeningRecords(studyId, ids.slice(i, i + SCREEN_DETAIL_MAX)).catch(() => null);
        if (!live) return;
        if (!r || !r.ok) { setDetailError(true); return; }
        setDetailError(false);
        setDetails((d) => ({ ...d, ...r.records }));
      }
    })();
    return () => { live = false; };
  }, [missingKey, studyId]);
  const done = dualOn ? pool.filter((r) => status(r.id) === "settled").length : pool.filter((r) => status(r.id) !== "todo" && status(r.id) !== "maybe").length;
  const conflicts = dualOn ? pool.filter((r) => status(r.id) === "conflict").length : 0;
  // ---- AI suggestions at title and abstract: shown beside each record; a decision is recorded only when the researcher accepts one. ----
  const unsuggested = pool.filter((r) => (dualOn ? status(r.id) === "todo" : !d(r.id).titleAbstract) && !suggestions[r.id]);
  const suggest = async () => {
    const targets = unsuggested.map((r) => r.id);
    stop.current = false;
    let credits = 0;
    setRun({ done: 0, total: targets.length, credits: 0, active: true });
    for (let i = 0; i < targets.length && !stop.current; i += SUGGEST_BATCH) {
      const batch = targets.slice(i, i + SUGGEST_BATCH);
      const key = crypto.randomUUID();
      // A big review reaches the limit on AI requests a minute. The run waits and carries on by itself, on the same model.
      const r = await retryWhenBusy(() => suggestScreening(studyId, batch, key), {
        waitMs: SUGGEST_WAIT_MS, retries: SUGGEST_RETRIES, stop,
        onWait: (waiting) => setRun({ done: i, total: targets.length, credits, active: true, waiting }),
      });
      if (stop.current) break;
      if (!r.ok) { onError(r.error); break; }
      credits += r.credits;
      setSuggestions((s) => ({ ...s, ...Object.fromEntries(r.suggestions.map((x) => [x.referenceId, x])) }));
      setRun({ done: Math.min(i + batch.length, targets.length), total: targets.length, credits, active: true });
    }
    setRun((x) => (x ? { ...x, active: false, waiting: false } : x));
  };
  const running = !!run?.active;
  // Records included at full text, for tying an extra report to its study. Labels come from the page, or from the records on screen.
  const includedOptions = refs.filter((r) => d(r.id).fullText === "include").map((r) => ({ id: r.id, label: includedLabels[r.id] ?? (details[r.id] ? `${details[r.id].label}: ${details[r.id].title}` : "A report") }));
  const critText = new Map(criteria.map((c) => [c.id, c.text]));

  const options: [Show, string][] = dualOn
    ? [["todo", stage === "ta" ? "To screen (yours)" : "To assess (yours)"], ["mine", "Waiting for a second reviewer"], ["conflict", `Disagreements${conflicts ? ` (${conflicts})` : ""}`], ["settled", "Decided"], ["all", "All"]]
    : stage === "ta"
      ? [["todo", "To screen"], ["maybe", "Maybe"], ["include", "Included"], ["exclude", "Excluded"], ["all", "All"]]
      : [["todo", "To assess"], ["include", "Included"], ["exclude", "Excluded"], ["not_retrieved", "Not retrieved"], ["all", "All"]];

  return (
    <section className="mt-4">
      <div className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-white p-3">
        <ReviewSetPicker canWrite={canWrite} collections={collections} inReview={inReview} references={references} setSize={refs.length} onChange={onReviewChange} others={others} onOthersChange={onOthersChange} />
        <div role="group" aria-label="Stage" className="flex gap-1">
          {([["ta", "Title and abstract"], ["ft", "Full text"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={stage === k} onClick={() => { setStage(k); setShow("todo"); }} className={`rounded-md border px-3 py-1.5 text-sm ${stage === k ? "border-cobalt bg-soft font-medium text-cobalt" : "border-navy/25 text-navy"}`}>{l}</button>
          ))}
        </div>
        <div><label htmlFor="sc-show" className="block text-xs text-navy/70">Show</label>
          <select id="sc-show" className={field} value={show} onChange={(e) => setShow(e.target.value as Show)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <p className="ml-auto text-sm text-navy/70" role="status">{done} of {pool.length} decided</p>
        {dual && (
          <div className="w-full">
            <label className="inline-flex items-center gap-2 text-sm text-navy">
              <input type="checkbox" checked={dualOn} disabled={!canWrite} onChange={(e) => void toggleDual(e.target.checked)} />
              Two reviewers screen each record
            </label>
            <Hint label="How dual screening works" className="mt-1">
              <p>Each reviewer decides on their own. You see the other reviewer&apos;s decision only after you have made yours.</p>
              <p>When both decide the same, that is the final decision. When they differ, or either says Maybe, the record goes to Disagreements, where any owner or editor sets the final decision.</p>
              <p>Decisions made before you switch this on are kept as final. The PRISMA diagram counts final decisions only.</p>
            </Hint>
          </div>
        )}
      </div>
      {dualOn && dual && <Agreement stage={stageKey} pairs={dual.agreement[stageKey]} names={dual.names} />}
      {stage === "ta" && canWrite && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-line bg-white p-3 text-sm">
          {criteria.length === 0 ? (
            <p className="text-navy/70">AI suggestions are checked against your eligibility criteria. Add inclusion and exclusion criteria to the protocol to use them.</p>
          ) : (
            <>
              <AiButton busy={running} busyLabel="Suggesting..." disabled={unsuggested.length === 0} onClick={() => void suggest()}
                label={unsuggested.length ? `Suggest for ${unsuggested.length} record${unsuggested.length === 1 ? "" : "s"} still to screen` : "Every record to screen has a suggestion"} />
              {running && <button type="button" className={btn} onClick={() => { stop.current = true; }}>Stop</button>}
              <span role="status" className="text-xs text-navy/65">
                {run ? `${run.waiting ? "Pausing for the AI's limit of requests a minute, then carrying on." : ""}${run.waiting ? " " : ""}${running ? "Suggesting" : "Suggested"} ${run.done} of ${run.total}${run.credits ? ` · ${run.credits.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credits` : ""}` : ""}
              </span>
              <Hint label="How suggestions work" className="w-full">Suggestions are checked against your {criteria.length} protocol criteria and the record&apos;s own words. They never decide: accept each one yourself, or decide differently.</Hint>
            </>
          )}
        </div>
      )}
      <Hint label="Where records come from" className="mt-2">If the project also holds background references, keep your search results in collections on the References tab and tick them under Records to screen. With none ticked, every reference in the project is screened. A search sent from the Literature Explorer gets a collection of its own, ticked for you when other collections are. Import records with &quot;Import file or Zotero&quot; or save them from the Literature Explorer.</Hint>

      {stage === "ft" && canWrite && criteria.length > 0 && Object.keys(pdfs).length > 0 && (
        <Hint label="AI help at full text" className="mt-2">For a record whose PDF is linked in the Library, Suggest from the PDF reads the paper against your {criteria.length} protocol criteria. It names the criteria, the exclusion reason for the PRISMA diagram and the words of the paper it relies on, checked against the PDF. Open PDF shows the paper beside the decision, with those words highlighted. It never decides: accept the suggestion yourself, or decide differently.</Hint>
      )}
      <WithPdf view={stage === "ft" ? pdfView : null} pane={pdfView && <PdfBeside view={pdfView} onPage={(page) => setPdfView({ ...pdfView, page })} onClose={() => setPdfView(null)} />}>
      {shown.length === 0 ? <p className="mt-4 rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">{pool.length ? "Nothing here. Choose another filter above." : stage === "ft" ? "No records included at title and abstract yet." : "No references to screen yet."}</p> : (
        <ul className="mt-3 space-y-3">
          {onScreen.map((r) => {
            const x = d(r.id);
            const info = details[r.id];
            if (!info) return <li key={r.id} className="rounded-md border border-line bg-white p-3 text-sm text-navy/50">{detailError ? "This record could not be loaded. Reload the page." : "Loading record..."}</li>;
            return (
              <li key={r.id} className="rounded-md border border-line bg-white p-3">
                <p className="text-sm font-medium text-navy">{info.link ? <a href={info.link} target="_blank" rel="noopener noreferrer" className="hover:text-cobalt">{info.title}</a> : info.title}</p>
                <p className="text-xs text-navy/65">{info.authors}{info.journal ? ` · ${info.journal}` : ""}</p>
                {stage === "ta" && (info.abstract ? <details className="mt-1.5 text-sm" open={!x.titleAbstract}><summary className="cursor-pointer text-xs text-navy/65">Abstract</summary><p className="mt-1 whitespace-pre-line text-navy/85">{info.abstract}</p></details> : <p className="mt-1 text-xs text-navy/50">No abstract saved with this reference.</p>)}
                {stage === "ta" && suggestions[r.id] && (
                  <SuggestionNote s={suggestions[r.id]} critText={critText} canAccept={canWrite && (dualOn ? rec(r.id).mine === null : !x.titleAbstract)} busy={busy === r.id}
                    onAccept={() => void (dualOn ? vote(r.id, ACCEPT_AS[suggestions[r.id].suggestion]) : decide(r.id, { ...x, titleAbstract: ACCEPT_AS[suggestions[r.id].suggestion] }))} />
                )}
                {stage === "ft" && pdfs[r.id] && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className={btn} aria-pressed={pdfView?.pdf.id === pdfs[r.id].id} onClick={() => setPdfView(pdfView?.pdf.id === pdfs[r.id].id ? null : { pdf: pdfs[r.id], page: ft[r.id]?.page ?? 1, quote: ft[r.id]?.quote ?? null })}><FileText className="h-3.5 w-3.5" aria-hidden="true" /> {pdfView?.pdf.id === pdfs[r.id].id ? "Close PDF" : "Open PDF"}</button>
                    {canWrite && criteria.length > 0 && !ft[r.id] && (dualOn ? rec(r.id).mine === null : !x.fullText) && (
                      <AiButton busy={ftBusy === r.id} busyLabel="Reading the PDF..." disabled={ftBusy !== null} onClick={() => void suggestFt(r.id)} label="Suggest from the PDF" />
                    )}
                  </div>
                )}
                {stage === "ft" && ft[r.id] && (
                  <FullTextNote s={ft[r.id]} critText={critText} busy={busy === r.id}
                    canAccept={canWrite && ft[r.id].suggestion !== "unsure" && (dualOn ? rec(r.id).mine === null : !x.fullText)}
                    onShow={pdfs[r.id] && ft[r.id].quote ? () => setPdfView({ pdf: pdfs[r.id], page: ft[r.id].page ?? 1, quote: ft[r.id].quote }) : null}
                    onAccept={() => {
                      const s2 = ft[r.id];
                      if (s2.suggestion === "include") void (dualOn ? vote(r.id, "include") : decide(r.id, { ...x, fullText: "include", reason: "" }));
                      else if (s2.suggestion === "exclude") void (dualOn ? vote(r.id, "exclude", s2.excludeReason ?? "") : decide(r.id, { ...x, fullText: "exclude", reason: s2.excludeReason ?? "" }));
                    }} />
                )}
                {!dualOn && stage === "ft" && x.fullText === "exclude" && <p className="mt-1 text-xs text-red-800">Excluded: {x.reason}</p>}
                {stage === "ft" && x.fullText === "include" && (
                  <StudyLink id={r.id} canWrite={canWrite} links={links} options={includedOptions} onChange={onLinkChange} />
                )}
                {dualOn && <DualRow r={rec(r.id)} final={finalOf(r.id)} reason={x.reason} names={dual?.names ?? {}} userId={userId} />}
                {canWrite && dualOn && (
                  <DualControls stage={stage} r={rec(r.id)} busy={busy === r.id}
                    onVote={(v) => {
                      if (stage === "ft" && v === "exclude" && rec(r.id).mine !== "exclude") { setReasonMode("own"); setReasonFor(reasonFor === r.id ? null : r.id); setReason(FULL_TEXT_REASONS[0]); return; }
                      void vote(r.id, rec(r.id).mine === v ? null : v);
                    }}
                    onResolve={(v) => {
                      if (stage === "ft" && v === "exclude") { setReasonMode("final"); setReasonFor(reasonFor === r.id ? null : r.id); setReason(x.reason || FULL_TEXT_REASONS[0]); return; }
                      void resolve(r.id, v);
                    }} />
                )}
                {canWrite && !dualOn && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {stage === "ta" ? ([["include", "Include"], ["maybe", "Maybe"], ["exclude", "Exclude"]] as [TitleAbstract, string][]).map(([v, l]) => (
                      <button key={v} type="button" disabled={busy === r.id} aria-pressed={x.titleAbstract === v} onClick={() => void decide(r.id, { ...x, titleAbstract: x.titleAbstract === v ? null : v })}
                        className={`rounded-md border px-3 py-1 text-xs font-medium ${x.titleAbstract === v ? (v === "exclude" ? "border-red-600 bg-red-600 text-white" : v === "maybe" ? "border-amber-500 bg-amber-500 text-white" : "border-teal bg-teal text-white") : "border-navy/25 text-navy hover:border-cobalt"}`}>{l}</button>
                    )) : (
                      <>
                        <button type="button" disabled={busy === r.id} aria-pressed={x.fullText === "include"} onClick={() => void decide(r.id, { ...x, fullText: x.fullText === "include" ? null : "include", reason: "" })} className={`rounded-md border px-3 py-1 text-xs font-medium ${x.fullText === "include" ? "border-teal bg-teal text-white" : "border-navy/25 text-navy hover:border-cobalt"}`}>Include in review</button>
                        <button type="button" disabled={busy === r.id} aria-pressed={x.fullText === "exclude"} onClick={() => { setReasonFor(reasonFor === r.id ? null : r.id); setReason(x.reason || FULL_TEXT_REASONS[0]); }} className={`rounded-md border px-3 py-1 text-xs font-medium ${x.fullText === "exclude" ? "border-red-600 bg-red-600 text-white" : "border-navy/25 text-navy hover:border-cobalt"}`}>Exclude...</button>
                        <button type="button" disabled={busy === r.id} aria-pressed={x.fullText === "not_retrieved"} onClick={() => void decide(r.id, { ...x, fullText: x.fullText === "not_retrieved" ? null : "not_retrieved", reason: "" })} className={`rounded-md border px-3 py-1 text-xs font-medium ${x.fullText === "not_retrieved" ? "border-navy bg-navy text-white" : "border-navy/25 text-navy hover:border-cobalt"}`}>Could not get full text</button>
                      </>
                    )}
                  </div>
                )}
                {canWrite && reasonFor === r.id && (
                  <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setReasonFor(null); void (dualOn ? (reasonMode === "final" ? resolve(r.id, "exclude", reason) : vote(r.id, "exclude", reason)) : decide(r.id, { ...x, fullText: "exclude", reason })); }}>
                    <div className="min-w-0 flex-1"><label htmlFor={`reason-${r.id}`} className="block text-xs text-navy/70">Reason for exclusion</label>
                      <input id={`reason-${r.id}`} list="ft-reasons" maxLength={300} className={field} value={reason} onChange={(e) => setReason(e.target.value)} />
                      <datalist id="ft-reasons">{FULL_TEXT_REASONS.map((x2) => <option key={x2} value={x2} />)}</datalist></div>
                    <button type="submit" disabled={!reason.trim()} className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Exclude</button>
                    <button type="button" onClick={() => setReasonFor(null)} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs text-navy">Cancel</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > visible && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={btn} onClick={() => setPaging({ view, n: visible + PAGE })}>Show {Math.min(PAGE, shown.length - visible)} more</button>
          <span className="text-xs text-navy/60">Showing {visible.toLocaleString("en-GB")} of {shown.length.toLocaleString("en-GB")}. Decided records leave this list, and the next ones move up.</span>
        </div>
      )}
      </WithPdf>
    </section>
  );
}

export type { FullText };

/** How long a suggestion run waits when the AI's per-minute limit turns a request away, and how often it tries again before stopping. */
const SUGGEST_WAIT_MS = 15_000;
const SUGGEST_RETRIES = 8;

const SUGGESTION_LABEL = { include: "Include", exclude: "Exclude", unsure: "Unsure" } as const;
const ACCEPT_LABEL = { include: "Accept: include", exclude: "Accept: exclude", unsure: "Mark as maybe" } as const;

const FT_ACCEPT = { include: "Accept: include in review", exclude: "Accept: exclude" } as const;

function FullTextNote({ s, critText, canAccept, busy, onAccept, onShow }: { s: FullTextSuggestion; critText: Map<string, string>; canAccept: boolean; busy: boolean; onAccept: () => void; onShow: (() => void) | null }) {
  const tone = s.suggestion === "include" ? "border-teal text-teal" : s.suggestion === "exclude" ? "border-red-600 text-red-700" : "border-amber-500 text-amber-700";
  return (
    <div className="mt-2 rounded-md border border-dashed border-navy/25 bg-soft/30 p-2 text-xs text-navy/80" aria-label="AI suggestion at full text">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-cobalt-dark"><Sparkles className="h-3 w-3" aria-hidden="true" />AI suggests from the PDF</span>
        <span className={`rounded border px-1.5 py-0.5 font-medium ${tone}`}>{SUGGESTION_LABEL[s.suggestion]}</span>
        {s.criteria.map((c) => <abbr key={c} title={critText.get(c)} className="rounded bg-white px-1 text-navy/70 no-underline">{c}</abbr>)}
        {canAccept && s.suggestion !== "unsure" && <button type="button" disabled={busy} onClick={onAccept} className="ml-auto rounded-md border border-cobalt px-2 py-0.5 font-medium text-cobalt hover:bg-cobalt hover:text-white disabled:opacity-50">{FT_ACCEPT[s.suggestion]}</button>}
      </div>
      {s.excludeReason && <p className="mt-1 font-medium text-navy">Reason: {s.excludeReason}</p>}
      <p className="mt-1">{s.reason}</p>
      {s.quote && (
        <blockquote className="mt-1 border-l-2 border-teal pl-2 text-navy/70">&ldquo;{s.quote}&rdquo;{s.page ? ` (page ${s.page})` : ""}
          {onShow && <button type="button" onClick={onShow} className="ml-2 text-cobalt underline-offset-2 hover:underline">Show in the PDF</button>}
        </blockquote>
      )}
      {s.downgradedFrom && <p className="mt-1 text-navy/55">The AI leaned towards {s.downgradedFrom}, but its reason did not match your criteria or the paper&apos;s words, so it is shown as unsure.</p>}
    </div>
  );
}

function SuggestionNote({ s, critText, canAccept, busy, onAccept }: { s: Suggestion; critText: Map<string, string>; canAccept: boolean; busy: boolean; onAccept: () => void }) {
  const tone = s.suggestion === "include" ? "border-teal text-teal" : s.suggestion === "exclude" ? "border-red-600 text-red-700" : "border-amber-500 text-amber-700";
  return (
    <div className="mt-2 rounded-md border border-dashed border-navy/25 bg-soft/30 p-2 text-xs text-navy/80" aria-label="AI suggestion">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-cobalt-dark"><Sparkles className="h-3 w-3" aria-hidden="true" />AI suggests</span>
        <span className={`rounded border px-1.5 py-0.5 font-medium ${tone}`}>{SUGGESTION_LABEL[s.suggestion]}</span>
        {s.criteria.map((c) => <abbr key={c} title={critText.get(c)} className="rounded bg-white px-1 text-navy/70 no-underline">{c}</abbr>)}
        {canAccept && <button type="button" disabled={busy} onClick={onAccept} className="ml-auto rounded-md border border-cobalt px-2 py-0.5 font-medium text-cobalt hover:bg-cobalt hover:text-white disabled:opacity-50">{ACCEPT_LABEL[s.suggestion]}</button>}
      </div>
      <p className="mt-1">{s.reason}</p>
      {s.quote && <blockquote className="mt-1 border-l-2 border-teal pl-2 text-navy/70">&ldquo;{s.quote}&rdquo;</blockquote>}
      {s.downgradedFrom && <p className="mt-1 text-navy/55">The AI leaned towards {s.downgradedFrom}, but its reason did not match your criteria or the record&apos;s words, so it is shown as unsure.</p>}
    </div>
  );
}

// ---- Dual screening ----

const DECISION_LABEL: Record<string, string> = { include: "Include", exclude: "Exclude", maybe: "Maybe", not_retrieved: "Could not get full text" };
const STATE_LABEL: Record<DualRecord["state"], string> = { waiting: "Waiting for a second reviewer", agreed: "Reviewers agree", conflict: "Reviewers disagree", resolved: "Final decision set" };

/** The votes shown to this reviewer and where the record stands. */
function DualRow({ r, final, reason, names, userId }: { r: DualRecord; final: string | null; reason: string; names: Record<string, string>; userId: string }) {
  const tone = r.state === "conflict" ? "text-amber-800" : r.state === "agreed" || r.state === "resolved" ? "text-teal" : "text-navy/60";
  return (
    <div className="mt-2 text-xs">
      <p className={`font-medium ${tone}`}>
        {r.state === "waiting" && r.mine === null ? "Not decided by you yet" : STATE_LABEL[r.state]}
        {final && (r.state === "agreed" || r.state === "resolved") ? `: ${DECISION_LABEL[final] ?? final}${final === "exclude" && reason ? ` (${reason})` : ""}` : ""}
      </p>
      {r.votes.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {r.votes.map((v) => (
            <li key={v.reviewerId} className="rounded border border-line bg-paper px-1.5 py-0.5 text-navy/80">
              {v.reviewerId === userId ? "You" : names[v.reviewerId] ?? "Another reviewer"}: {DECISION_LABEL[v.decision] ?? v.decision}{v.reason ? ` (${v.reason})` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Your own vote, and for a disagreement (or a decision already set) the buttons that set the final decision. */
function DualControls({ stage, r, busy, onVote, onResolve }: { stage: "ta" | "ft"; r: DualRecord; busy: boolean; onVote: (v: string) => void; onResolve: (v: string | null) => void }) {
  const own: [string, string][] = stage === "ta" ? [["include", "Include"], ["maybe", "Maybe"], ["exclude", "Exclude"]] : [["include", "Include in review"], ["exclude", "Exclude..."], ["not_retrieved", "Could not get full text"]];
  const finals: [string, string][] = stage === "ta" ? [["include", "Include"], ["exclude", "Exclude"]] : [["include", "Include"], ["exclude", "Exclude..."], ["not_retrieved", "Not retrieved"]];
  const pressed = (v: string) => (v === "exclude" ? "border-red-600 bg-red-600 text-white" : v === "maybe" ? "border-amber-500 bg-amber-500 text-white" : v === "not_retrieved" ? "border-navy bg-navy text-white" : "border-teal bg-teal text-white");
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Your decision">
        <span className="text-xs text-navy/60">You:</span>
        {own.map(([v, l]) => (
          <button key={v} type="button" disabled={busy} aria-pressed={r.mine === v} onClick={() => onVote(v)}
            className={`rounded-md border px-3 py-1 text-xs font-medium ${r.mine === v ? pressed(v) : "border-navy/25 text-navy hover:border-cobalt"}`}>{l}</button>
        ))}
      </div>
      {(r.state === "conflict" || r.state === "resolved") && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 p-2" role="group" aria-label="Final decision">
          <span className="text-xs text-amber-900">{r.state === "conflict" ? "Resolve:" : "Final:"}</span>
          {finals.map(([v, l]) => (
            <button key={v} type="button" disabled={busy} onClick={() => onResolve(v)} className="rounded-md border border-amber-600 px-3 py-1 text-xs font-medium text-amber-900 hover:bg-amber-600 hover:text-white disabled:opacity-50">{l}</button>
          ))}
          {r.state === "resolved" && r.votes.length > 0 && <button type="button" disabled={busy} onClick={() => onResolve(null)} className="rounded-md border border-navy/25 px-3 py-1 text-xs text-navy disabled:opacity-50">Go by the votes</button>}
        </div>
      )}
    </div>
  );
}

/** Agreement between reviewers at this stage, and a methods sentence built from it. */
function Agreement({ stage, pairs, names }: { stage: Stage; pairs: PairAgreement[]; names: Record<string, string> }) {
  const [copied, setCopied] = useState(false);
  const name = (id: string) => names[id] ?? "A reviewer";
  const top = pairs[0] ?? null;
  const sentence = methodsSentence(stage === "title_abstract" ? top : null, stage === "full_text" ? top : null);
  return (
    <div className="mt-3 rounded-md border border-line bg-white p-3 text-sm">
      <p className="font-medium text-navy">Agreement between reviewers</p>
      {pairs.length === 0 ? (
        <p className="mt-1 text-xs text-navy/65">Shown once two reviewers have both decided at least one record at this stage.</p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-xs text-navy/80">
          {pairs.slice(0, 5).map((p) => (
            <li key={`${p.a}-${p.b}`}>{name(p.a)} and {name(p.b)}: {Math.round(p.agreement * 100)}% on {p.n} record{p.n === 1 ? "" : "s"}, kappa {p.kappa === null ? "not defined" : `${p.kappa.toFixed(2)} (${kappaWords(p.kappa)})`}</li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={() => void navigator.clipboard?.writeText(sentence).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>{copied ? "Copied" : "Copy methods sentence"}</button>
        <Hint label="About these figures">
          <p>Cohen&apos;s kappa is agreement beyond chance, on the records both reviewers decided. Figures update when you reload the page.</p>
          <p className="text-navy/80">{sentence}</p>
        </Hint>
      </div>
    </div>
  );
}

/** Which study an included report belongs to: its own, or the study of another included report (Cochrane: collate reports of a study). */
function StudyLink({ id, canWrite, links, options, onChange }: { id: string; canWrite: boolean; links: Record<string, string>; options: { id: string; label: string }[]; onChange: (id: string, main: string | null) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const hasReports = Object.values(links).includes(id);
  const others = options.filter((o) => o.id !== id && !links[o.id]);
  const value = links[id] ?? "";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-navy/75">
      <label htmlFor={`study-${id}`}>Study</label>
      <select id={`study-${id}`} disabled={!canWrite || busy || hasReports} value={value} className="max-w-full rounded-md border border-navy/25 bg-white px-2 py-1 text-xs text-navy sm:max-w-md"
        onChange={(e) => { setBusy(true); void onChange(id, e.target.value || null).finally(() => setBusy(false)); }}>
        <option value="">Its own study</option>
        {others.map((o) => <option key={o.id} value={o.id}>Same study as {o.label.length > 90 ? `${o.label.slice(0, 89)}…` : o.label}</option>)}
      </select>
      {hasReports && <span>Other reports belong to this study.</span>}
    </div>
  );
}
