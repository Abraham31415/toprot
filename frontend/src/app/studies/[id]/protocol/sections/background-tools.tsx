"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import { Hint } from "@/components/ds/hint";
import type { AiMode } from "@/lib/ai/modes";
import { FIELD_SCOPE, type BackgroundKey, type PaperScope } from "@/lib/protocol/background";
import { findQuery, type CheckItem, type FieldDraft, type Place } from "@/lib/protocol/background-ai";
import { saveFoundWork } from "../../writing/actions";
import { filePdf, pdfsInLibraryForDois, savePdfFromDoi } from "@/app/library/actions";
import {
  checkBackground, draftBackgroundField, findBackgroundPapers, libraryPapersToFile, type FindOutcome,
} from "../background-actions";

const btn = "font-medium text-cobalt hover:underline disabled:cursor-not-allowed disabled:text-navy/40 disabled:no-underline";
const control = "w-full min-w-0 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-navy outline-none focus:border-navy/35";
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const credits = (n: number) => (n ? ` ${n} credit${n === 1 ? "" : "s"} used.` : "");

type Panel = "refs" | "draft" | null;

/**
 * Under one Background field, on one line: what `lead` holds (the AI draft tag and Accept, when the part is an unaccepted draft),
 * Add references (find papers online, or file papers from the library, upload or import) and Draft, which drafts the field from the
 * papers filed to the project (reorganisation plan, PR 11). Draft stays off until a paper is filed, so it never writes from memory.
 */
export function FieldTools({ studyId, field, title, place, papers, readOnly, lead, onCite, onUseDraft }: {
  studyId: string; field: BackgroundKey; title: string; place: Place;
  /** Papers in the project's References. */
  papers: number;
  readOnly: boolean;
  /** Shown first on the line, also when read-only. */
  lead?: ReactNode;
  onCite: (referenceId: string) => void;
  onUseDraft: (draft: FieldDraft) => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [source, setSource] = useState<"find" | "library">("find");
  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  if (readOnly) return lead ? <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">{lead}</div> : null;
  return (
    <div className="mt-1 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {lead}
        <button type="button" className={btn} aria-expanded={panel === "refs"} onClick={() => toggle("refs")}>
          <span className="inline-flex items-center gap-0.5">Add references<ChevronDown className={`h-3.5 w-3.5 transition-transform ${panel === "refs" ? "rotate-180" : ""}`} aria-hidden="true" /></span>
        </button>
        <button type="button" className={btn} aria-expanded={panel === "draft"} onClick={() => toggle("draft")} disabled={papers === 0}
          title={papers === 0 ? "File a paper to this project first" : undefined}>
          <span className="inline-flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Draft</span>
        </button>
      </div>
      {papers === 0 && panel === null && (
        <p className="mt-1 text-navy/60">Draft is off until a paper is filed to this project.</p>
      )}
      {panel === "refs" && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-line p-2">
          <div role="group" aria-label="Where to add references from" className="flex w-fit rounded-lg border border-line p-0.5">
            {([["find", "Find papers"], ["library", "My library"]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={source === id} onClick={() => setSource(id)}
                className={`rounded-md px-2.5 py-1 font-medium ${source === id ? "bg-cobalt text-white" : "text-navy/70 hover:text-cobalt"}`}>
                {label}
              </button>
            ))}
          </div>
          {source === "find" ? <FindPanel studyId={studyId} field={field} title={title} place={place} onCite={onCite} /> : <LibraryPanel studyId={studyId} />}
        </div>
      )}
      {panel === "draft" && <DraftPanel studyId={studyId} field={field} place={place} onUse={(d) => { onUseDraft(d); setPanel(null); }} />}
    </div>
  );
}

function FindPanel({ studyId, field, title, place, onCite }: { studyId: string; field: BackgroundKey; title: string; place: Place; onCite: (id: string) => void }) {
  const router = useRouter();
  const fixed = FIELD_SCOPE[field];
  const [scope, setScope] = useState<PaperScope>(fixed ?? "world");
  const [query, setQuery] = useState(() => findQuery(title, field, fixed ?? "world", place));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<FindOutcome | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [saved, setSaved] = useState<Set<number>>(new Set());
  const [pdfNote, setPdfNote] = useState<string | null>(null);

  const search = async () => {
    setBusy(true); setError(null);
    const r = await findBackgroundPapers(studyId, query);
    setBusy(false);
    if (r.error || !r.value) { setError(r.error ?? "The search failed."); setFound(null); return; }
    setFound(r.value); setSaved(new Set());
  };
  const save = async (i: number) => {
    if (!found) return;
    setSaving(i); setError(null);
    const r = await saveFoundWork(studyId, found.papers[i].work);
    setSaving(null);
    if (r.error || !r.row) { setError(r.error ?? "The paper could not be saved."); return; }
    setSaved((s) => new Set(s).add(i));
    onCite(r.row.id);
    router.refresh();
    // Its free PDF, when there is one, goes into the library filed under this project, as Save and cite in Writing does. Best effort.
    const doi = found.papers[i].work.doi;
    if (doi) {
      const refId = r.row.id;
      void (async () => {
        const existing = Object.values(await pdfsInLibraryForDois([doi]))[0];
        if (existing) { if (!(await filePdf(existing, studyId)).error) setPdfNote("Its PDF, already in your library, is now filed under this project."); return; }
        const pdf = await savePdfFromDoi(doi, { studyId, referenceId: refId });
        if (pdf.ok) setPdfNote("Its free PDF was saved to your library, filed under this project.");
        else if (pdf.duplicateOf && !(await filePdf(pdf.duplicateOf, studyId)).error) setPdfNote("Its PDF, already in your library, is now filed under this project.");
      })().catch(() => undefined);
    }
  };
  const scopes: { id: PaperScope; label: string }[] = [
    { id: "world", label: "Worldwide" },
    ...(place.region ? [{ id: "region" as const, label: place.region }] : []),
    ...(place.country ? [{ id: "country" as const, label: place.country }] : []),
  ];

  return (
    <div className="flex flex-col gap-2">
      {fixed && scopes.length > 1 && (
        <select value={scope} aria-label="Where the papers are about" className={control}
          onChange={(e) => { const s = e.target.value as PaperScope; setScope(s); setQuery(findQuery(title, field, s, place)); }}>
          {scopes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search words" className={control} />
        <button type="submit" disabled={busy || query.trim().length < 3} className="shrink-0 rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Searching..." : "Search"}
        </button>
      </form>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {pdfNote && <p role="status" className="text-navy/70">{pdfNote}</p>}
      {found && (
        <>
          {found.unavailable.length > 0 && <p className="text-navy/60">{found.unavailable.join(" and ")} could not be searched this time.</p>}
          {found.papers.length === 0 ? <p className="text-navy/70">Nothing new found. Try other words.</p> : (
            <ul className="flex flex-col divide-y divide-line">
              {found.papers.map((p, i) => (
                <li key={i} className="flex flex-col gap-0.5 py-2">
                  <span className="text-sm text-navy">{p.title}</span>
                  <span className="text-navy/60">{p.label}{p.hasAbstract ? "" : " · no abstract, so it cannot be drafted from until you add one"}</span>
                  {p.snippet && <span className="line-clamp-2 text-navy/70">{p.snippet}</span>}
                  <button type="button" className={`${btn} self-start`} disabled={saving !== null || saved.has(i)} onClick={() => void save(i)}>
                    {saved.has(i) ? "Saved and cited" : saving === i ? "Saving..." : "Save and cite"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function LibraryPanel({ studyId }: { studyId: string }) {
  const router = useRouter();
  const [papers, setPapers] = useState<{ id: string; title: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const loading = papers === null && !error;
  useEffect(() => {
    let live = true;
    void libraryPapersToFile(studyId).then((r) => {
      if (!live) return;
      if (r.error) setError(r.error); else setPapers(r.papers ?? []);
    });
    return () => { live = false; };
  }, [studyId]);
  const file = async (id: string) => {
    setBusy(id);
    const r = await filePdf(id, studyId);
    setBusy(null);
    setNotes((n) => ({ ...n, [id]: r.error ?? r.note ?? "Filed." }));
    if (!r.error) router.refresh();
  };
  return (
    <div className="flex flex-col gap-2">
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {loading && <p className="text-navy/60">Loading your library...</p>}
      {papers && papers.length === 0 && <p className="text-navy/70">Every paper in your library is already filed here.</p>}
      {papers && papers.length > 0 && (
        <ul className="flex max-h-56 flex-col divide-y divide-line overflow-y-auto">
          {papers.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-2 py-1.5">
              <span className="min-w-0 break-words text-navy">{p.title}{notes[p.id] && <span className="block text-navy/60">{notes[p.id]}</span>}</span>
              {!notes[p.id] && <button type="button" className={`${btn} shrink-0`} disabled={busy !== null} onClick={() => void file(p.id)}>{busy === p.id ? "Filing..." : "File here"}</button>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-navy/60">
        Or <Link href={`/library?file=${studyId}`} className="text-cobalt underline">upload a PDF</Link> filed under this project, or{" "}
        <Link href={`/studies/${studyId}/references`} className="text-cobalt underline">import a RIS, BibTeX or EndNote file</Link>.
      </p>
    </div>
  );
}

function DraftPanel({ studyId, field, place, onUse }: { studyId: string; field: BackgroundKey; place: Place; onUse: (d: FieldDraft) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<(FieldDraft & { papers: number }) | null>(null);
  const [used, setUsed] = useState(0);
  const [mode, setMode] = useState<AiMode>("standard");
  const run = async () => {
    setBusy(true); setError(null); setDraft(null);
    const r = await draftBackgroundField(studyId, field, place, newKey(), mode);
    setBusy(false);
    if ("error" in r) { setError(r.error); return; }
    setDraft(r.value); setUsed(r.credits);
  };
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-line p-2">
      {!draft && (
        <div className="flex flex-wrap items-center gap-3">
          <AiButton label="Draft this part" busyLabel="Drafting..." busy={busy} tone="primary" onClick={() => void run()} />
          <AiModeSwitch value={mode} onChange={setMode} disabled={busy} />
        </div>
      )}
      <AiError message={error} />
      {draft && (
        <>
          <AiLabel note="Drafted by AI only from the papers filed to this project. Check each sentence against the paper it cites before you keep it." />
          {draft.text ? <p className="whitespace-pre-line rounded bg-soft/60 p-2 text-sm text-navy">{draft.text}</p> : <p className="text-navy/70">Your filed papers do not give enough for this part yet.</p>}
          {draft.leftOut > 0 && <p className="text-navy/70">{draft.leftOut} sentence{draft.leftOut === 1 ? " was" : "s were"} left out because a figure or claim could not be found in the paper it cites.</p>}
          {draft.gaps.length > 0 && (
            <div className="text-navy/80">
              <p className="font-medium">For you to fill:</p>
              <ul className="list-disc pl-4">{draft.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
            </div>
          )}
          <p className="text-navy/60">Read from {draft.papers} source{draft.papers === 1 ? "" : "s"}.{credits(used)}</p>
          <div className="flex flex-wrap gap-4">
            {draft.text && <button type="button" className={btn} onClick={() => onUse(draft)}>Add to this part</button>}
            <button type="button" className={btn} onClick={() => void run()} disabled={busy}>{busy ? "Drafting..." : "Draft again"}</button>
          </div>
        </>
      )}
    </div>
  );
}

/** One button: do the problem, the gap and the justification fit the objectives? */
export function BackgroundCheck({ studyId, fields, readOnly }: { studyId: string; fields: Partial<Record<BackgroundKey, string>>; readOnly: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<CheckItem[] | null>(null);
  const [used, setUsed] = useState(0);
  const [mode, setMode] = useState<AiMode>("standard");
  if (readOnly) return null;
  const run = async () => {
    setBusy(true); setError(null);
    const r = await checkBackground(studyId, { problem: fields.problem ?? "", gap: fields.gap ?? "", justification: fields.justification ?? "" }, newKey(), mode);
    setBusy(false);
    if ("error" in r) { setError(r.error); return; }
    setItems(r.value.items); setUsed(r.credits);
  };
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-navy">Check against your objectives</span>
        <AiButton label={items ? "Check again" : "Check"} busyLabel="Checking..." busy={busy} onClick={() => void run()} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AiModeSwitch value={mode} onChange={setMode} disabled={busy} />
        <Hint label="What this checks" compact>Whether the problem, the gap and the justification fit your saved objectives and research questions.</Hint>
      </div>
      <AiError message={error} />
      {items && items.length > 0 && <AiLabel />}
      {items && (items.length === 0
        ? <p className="text-xs text-navy/80">No issues found.{credits(used)}</p>
        : (
          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-navy/85">
            {items.map((it, i) => <li key={i}>{it.issue}{it.quote && <span className="block text-navy/60">&ldquo;{it.quote}&rdquo;</span>}</li>)}
          </ul>
        ))}
    </div>
  );
}
