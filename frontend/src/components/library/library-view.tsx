"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, FileWarning, Search, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { prepareUploads, registerPdf, searchLibrary, type SearchHit } from "@/app/library/actions";
import { duplicateMap, type SamePaper } from "@/lib/pdf/duplicates";
import { linkNote } from "@/lib/pdf/link";
import { askDocuments, compareDocuments } from "@/app/library/ai-actions";
import { meaningSearchStatus, prepareMeaningSearch, searchByMeaning } from "@/app/library/meaning-actions";
import type { AskResult, VerifiedPaper } from "@/lib/pdf/qa";
import { AnswerView, CompareView, Headline } from "./grounded-views";
import { runOcr } from "./run-ocr";
import { DownloadCsvButton, SaveNoteButton } from "./ai-note-buttons";
import { formatBytes, limitsLine, uploadVerdict, type LibraryLimits } from "@/lib/pdf/limits";
import { CloudPickButtons } from "@/components/cloud/cloud-pick";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";

export type LibraryDoc = {
  id: string; title: string; status: "ready" | "no_text" | "failed"; page_count: number | null; file_size: number;
  folder: string | null; tags: string[]; doi: string | null; study_id: string | null; reference_id: string | null; created_at: string;
  text_source: "pdf" | "ocr" | "mixed"; ocr_pending: number[]; shared_with_project?: boolean;
  /** The projects it is filed under (reorganisation plan, PR 8). */
  projects?: { id: string; title: string; referenceId: string | null; shared: boolean }[];
};

const field = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";
const mb = formatBytes;

type Upload = { key: string; name: string; state: "uploading" | "reading" | "ocr" | "done" | "error"; message?: string; id?: string; linkNote?: string; samePaper?: SamePaper[] };
const REASON: Record<SamePaper["reason"], string> = { doi: "same DOI", title: "a very similar title" };

export function LibraryView({ docs, userId, limits, meaningSearch = false, studies = [], initialFileUnder = "" }: {
  docs: LibraryDoc[]; userId: string; limits: LibraryLimits; meaningSearch?: boolean;
  /** The user's own projects, to file new PDFs under and to filter by. */
  studies?: { id: string; title: string }[];
  /** A project to file new PDFs under from the start, when it is one of `studies`. */
  initialFileUnder?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [filter, setFilter] = useState("");
  const [folder, setFolder] = useState("");
  const [tag, setTag] = useState("");
  // "" all, "none" unfiled, or a project id.
  const [project, setProject] = useState("");
  const [fileUnder, setFileUnder] = useState(() => (studies.some((s) => s.id === initialFileUnder) ? initialFileUnder : ""));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [byMeaning, setByMeaning] = useState(meaningSearch);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{ result: AskResult; usedAi: boolean; question: string } | null>(null);
  const [papers, setPapers] = useState<VerifiedPaper[] | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<AiMode>("standard");
  const [which, setWhich] = useState<"ask" | "compare" | null>(null);
  const [pending, start] = useTransition();
  const [drag, setDrag] = useState(false);

  // For a team allowance this includes the other members' PDFs.
  const used = limits.bytes, quota = limits.maxStorageBytes;
  const folders = useMemo(() => [...new Set(docs.map((d) => d.folder).filter((f): f is string => !!f))].sort(), [docs]);
  const tags = useMemo(() => [...new Set(docs.flatMap((d) => d.tags))].sort(), [docs]);
  const inProject = (d: LibraryDoc) => !project || (project === "none" ? !d.projects?.length : !!d.projects?.some((p) => p.id === project));
  const shown = docs.filter((d) => inProject(d) && (!folder || d.folder === folder) && (!tag || d.tags.includes(tag)) && (!filter.trim() || `${d.title} ${d.doi ?? ""} ${d.tags.join(" ")}`.toLowerCase().includes(filter.trim().toLowerCase())));
  const readable = docs.filter((d) => d.status === "ready");
  const linkedToReference = useMemo(() => new Set(docs.filter((d) => d.projects?.some((p) => p.referenceId)).map((d) => d.id)), [docs]);
  const canSend = (id: string) => linkedToReference.has(id);
  // Different files that are probably the same paper (a preprint and the published version, say), flagged for the user to check.
  const twins = useMemo(() => duplicateMap(docs), [docs]);

  const setUp = (key: string, patch: Partial<Upload>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function addFiles(files: FileList | File[]) {
    const supabase = createClient();
    // Clears out this user's own failed uploads first, so they stop counting toward the storage limit.
    await prepareUploads().catch(() => undefined);
    let usedNow = used, count = limits.documents;
    const toOcr: { key: string; id: string; pages: number; total: number }[] = [];
    for (const file of Array.from(files)) {
      const key = crypto.randomUUID();
      setUploads((u) => [...u, { key, name: file.name, state: "uploading" }]);
      const looksPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (!looksPdf) { setUp(key, { state: "error", message: "Only PDF files can be added." }); continue; }
      if (file.size === 0) { setUp(key, { state: "error", message: "The file is empty." }); continue; }
      const refused = uploadVerdict({ ...limits, documents: count, bytes: usedNow }, file.size);
      if (refused) { setUp(key, { state: "error", message: refused }); continue; }
      const id = crypto.randomUUID();
      const { error } = await supabase.storage.from("research-pdfs").upload(`${userId}/${id}.pdf`, file, { contentType: "application/pdf", upsert: false });
      if (error) { setUp(key, { state: "error", message: "Upload failed. Check your connection and your library's storage limit." }); continue; }
      setUp(key, { state: "reading" });
      const r = await registerPdf(id, file.name, fileUnder || null);
      if (r.ok) {
        usedNow += file.size; count++;
        setUp(key, { id: r.id, linkNote: linkNote(r.linked), samePaper: r.samePaper });
        if (r.ocrPages > 0) {
          toOcr.push({ key, id: r.id, pages: r.ocrPages, total: r.pages });
          setUp(key, { state: "ocr", message: `Added (${r.pages} pages). ${r.ocrPages} scanned page${r.ocrPages === 1 ? "" : "s"} will be read with OCR.` });
        } else setUp(key, { state: "done", message: r.truncated ? `Added (${r.pages} pages). Very long text was cut off for search.` : `Added (${r.pages} pages).` });
      } else setUp(key, { state: "error", message: r.error });
    }
    router.refresh();
    // OCR runs after every file is uploaded, one PDF at a time, a batch of pages per request.
    for (const j of toOcr) {
      const out = await runOcr(j.id, (left) => setUp(j.key, { state: "ocr", message: `Reading scanned pages with OCR: ${j.pages - left} of ${j.pages} done.` }));
      setUp(j.key, out.ok
        ? { state: "done", message: out.status === "ready" ? `Added (${j.total} pages). Scanned pages were read with OCR; check quotes from them against the original.` : `Added (${j.total} pages). OCR found no readable text, so search and questions cannot use it.` }
        : { state: "error", message: out.error });
    }
    if (toOcr.length) router.refresh();
  }

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = [...selected].filter((id) => docs.some((d) => d.id === id));

  const runSearch = () => start(async () => {
    setSearchError(null); setHits(null); setSearchNote(null);
    if (meaningSearch && byMeaning) {
      // Older PDFs are prepared for meaning search the first time it is used, a batch of passages per request.
      const st = await meaningSearchStatus();
      let unprepared = false;
      if (st.enabled && st.pending > 0) {
        const total = st.pending;
        let left = total;
        for (let i = 0; i < 200 && left > 0; i++) {
          setSearchNote(`Preparing your PDFs for meaning search: ${total - left} of ${total} passages done.`);
          const p = await prepareMeaningSearch();
          // Preparing failed (often the embedding service rate limiting us): search anyway, and finish preparing next time.
          if ("error" in p) { unprepared = true; break; }
          if (p.remaining >= left) break;
          left = p.remaining;
        }
        setSearchNote(null);
      }
      if (st.enabled) {
        const r = await searchByMeaning(q, chosen.length ? chosen : undefined);
        if ("error" in r) { setSearchError(r.error); return; }
        setHits(r.hits);
        if (r.note) setSearchNote(r.note);
        else if (unprepared) setSearchNote("Some of your PDFs are not ready for meaning search yet, so their passages match by words only. Search again later to finish preparing them.");
        return;
      }
    }
    const r = await searchLibrary(q, chosen.length ? chosen : undefined);
    if ("error" in r) setSearchError(r.error); else setHits(r.hits);
  });
  const ask = () => start(async () => {
    setWhich("ask"); setAiError(null); setAnswer(null); setPapers(null);
    const asked = question;
    const r = await askDocuments(asked, chosen, crypto.randomUUID(), aiMode);
    if ("error" in r) setAiError(r.error); else setAnswer({ ...r, question: asked });
  });
  const compare = () => start(async () => {
    setWhich("compare"); setAiError(null); setAnswer(null); setPapers(null);
    const r = await compareDocuments(chosen, crypto.randomUUID(), aiMode);
    if ("error" in r) setAiError(r.error); else setPapers(r.papers);
  });

  return (
    <div className="space-y-6">
      <section
        aria-label="Add PDFs" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
        className={`rounded-md border-2 border-dashed p-4 text-center ${drag ? "border-cobalt bg-soft/60" : "border-line bg-white"}`}
      >
        <Upload className="mx-auto h-5 w-5 text-cobalt" aria-hidden="true" />
        <p className="mt-1 text-sm text-navy">Drop PDFs here, or <button type="button" onClick={() => input.current?.click()} className="font-medium text-cobalt underline">choose files</button></p>
        <input ref={input} type="file" accept="application/pdf,.pdf" multiple className="sr-only" aria-label="Choose PDF files" onChange={(e) => { if (e.target.files?.length) void addFiles(e.target.files); e.target.value = ""; }} />
        <CloudPickButtons className="mt-2 flex justify-center" accept=".pdf" multiple onFiles={(files) => addFiles(files)} />
        {studies.length > 0 && (
          <label className="mx-auto mt-2 flex max-w-sm items-center gap-2 text-left text-xs text-navy">
            <span className="shrink-0">File under</span>
            <select className={`${field} py-1.5`} value={fileUnder} onChange={(e) => setFileUnder(e.target.value)} aria-label="Project to file new PDFs under">
              <option value="">No project</option>
              {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
        )}
        <p className="mt-1 text-xs text-navy/60">Up to {mb(limits.maxFileBytes)} and 400 pages each. {limitsLine(limits)}{limits.plan === "free" ? <> <Link href="/pricing" className="text-cobalt underline">More room on paid plans</Link>.</> : null}</p>
        <div className="mx-auto mt-2 max-w-sm" aria-label={`Storage used: ${mb(used)} of ${mb(quota)}`}>
          <div className="h-1.5 overflow-hidden rounded bg-line"><div className={`h-full ${used > quota * 0.9 ? "bg-red-600" : "bg-cobalt"}`} style={{ width: `${Math.min(100, (used / quota) * 100)}%` }} /></div>
          <p className="mt-1 text-xs text-navy/60">{mb(used)} of {mb(quota)} used · {limits.documents.toLocaleString("en-US")} of {limits.maxDocuments.toLocaleString("en-US")} PDFs{limits.scope === "team" ? " (whole team)" : ""}</p>
        </div>
        {uploads.length > 0 && (
          <ul className="mx-auto mt-3 max-w-xl space-y-1 text-left" aria-live="polite">
            {uploads.map((u) => (
              <li key={u.key} className={`text-xs ${u.state === "error" ? "text-red-700" : "text-navy/80"}`}>
                <span className="font-medium">{u.name}</span>: {u.state === "uploading" ? "uploading..." : u.state === "reading" ? "reading the text..." : u.message}{u.state === "ocr" ? " Keep this page open." : ""}
                {u.linkNote && <span className="block text-teal-ink">{u.linkNote}</span>}
                {u.samePaper?.map((d) => (
                  <span key={d.id} className="block text-amber-800">Possibly the same paper as <Link href={`/library/${d.id}`} className="underline">{d.title}</Link> ({REASON[d.reason]}). If it is, open both and delete one.</span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Your PDFs">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[12rem] flex-1">
            <label htmlFor="lib-filter" className="text-xs font-medium text-navy">Filter by title, DOI or tag</label>
            <input id="lib-filter" className={`${field} mt-1`} value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {studies.length > 0 && (
            <div>
              <label htmlFor="lib-project" className="text-xs font-medium text-navy">Project</label>
              <select id="lib-project" className={`${field} mt-1`} value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">All</option>
                <option value="none">Not filed</option>
                {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </div>
          )}
          {folders.length > 0 && (
            <div>
              <label htmlFor="lib-folder" className="text-xs font-medium text-navy">Folder</label>
              <select id="lib-folder" className={`${field} mt-1`} value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">All</option>{folders.map((f) => <option key={f} value={f}>{f}</option>)}</select>
            </div>
          )}
        </div>
        {tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Filter by tag">{tags.map((t) => <button key={t} type="button" aria-pressed={tag === t} onClick={() => setTag(tag === t ? "" : t)} className={`rounded-full border px-2.5 py-0.5 text-xs ${tag === t ? "border-cobalt bg-cobalt text-white" : "border-navy/25 text-navy hover:border-cobalt"}`}>{t}</button>)}</div>}

        {docs.length === 0 ? <p className="mt-3 rounded-md border border-line bg-white p-4 text-sm text-navy/65">No PDFs yet. Add one above.</p> : (
          <ul className="mt-3 divide-y divide-line rounded-md border border-line bg-white">
            {shown.length === 0 && <li className="p-3 text-sm text-navy/60">No PDFs match the filter.</li>}
            {shown.map((d) => (
              <li key={d.id} className="flex items-start gap-3 px-3 py-2.5">
                <input type="checkbox" className="mt-1.5" checked={selected.has(d.id)} onChange={() => toggle(d.id)} aria-label={`Select ${d.title}`} />
                {d.status === "ready" ? <FileText className="mt-0.5 h-4 w-4 shrink-0 text-cobalt" aria-hidden="true" /> : <FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />}
                <div className="min-w-0 flex-1">
                  <Link href={`/library/${d.id}`} className="block truncate text-sm font-medium text-navy hover:text-cobalt">{d.title}</Link>
                  <p className="text-xs text-navy/60">{d.page_count ?? "?"} pages · {mb(d.file_size)}{d.folder ? ` · ${d.folder}` : ""}{d.doi ? ` · DOI ${d.doi}` : ""}{d.projects?.length ? ` · filed under ${d.projects.map((p) => p.title).join(", ")}` : ""}{d.projects?.some((p) => p.shared) ? " · shared with a project team" : ""}{d.ocr_pending.length > 0 ? ` · OCR not finished (${d.ocr_pending.length} pages left; open to continue)` : d.status !== "ready" ? " · no searchable text" : d.text_source !== "pdf" ? " · text read by OCR" : ""}</p>
                  {twins.get(d.id) && <p className="text-xs text-amber-800">Possibly the same paper as <Link href={`/library/${twins.get(d.id)!.id}`} className="underline">{twins.get(d.id)!.title}</Link> ({REASON[twins.get(d.id)!.reason]})</p>}
                  {d.tags.length > 0 && <p className="mt-0.5 flex flex-wrap gap-1">{d.tags.map((t) => <span key={t} className="rounded bg-soft px-1.5 text-xs text-navy">{t}</span>)}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {docs.length > 0 && <p className="mt-2 text-xs text-navy/60">{chosen.length ? `${chosen.length} selected. Search and questions below use only the selected PDFs.` : "Nothing selected: search and questions use all PDFs with searchable text."} <button type="button" className="underline" onClick={() => setSelected(new Set(readable.map((d) => d.id)))}>Select all readable</button> · <button type="button" className="underline" onClick={() => setSelected(new Set())}>Clear</button></p>}
      </section>

      {readable.length > 0 && (
        <>
          <section aria-labelledby="lib-search-h" className="rounded-md border border-line bg-white p-4">
            <h2 id="lib-search-h" className="text-sm font-semibold text-navy">Search inside your PDFs</h2>
            <div className="mt-2 flex gap-2">
              <label htmlFor="lib-q" className="sr-only">Search text</label>
              <input id="lib-q" className={field} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim().length > 1 && runSearch()} placeholder="Words or a phrase, e.g. sample size calculation" />
              <button type="button" disabled={pending || q.trim().length < 2} onClick={runSearch} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50"><Search className="h-4 w-4" aria-hidden="true" /> Search</button>
            </div>
            {meaningSearch && (
              <label className="mt-2 flex items-start gap-2 text-xs text-navy/75">
                <input type="checkbox" className="mt-0.5" checked={byMeaning} onChange={(e) => setByMeaning(e.target.checked)} />
                <span>Also match by meaning, so &quot;infant mortality&quot; finds &quot;deaths in the first year of life&quot;. Passages are compared using embeddings from Voyage AI.</span>
              </label>
            )}
            {searchNote && <p role="status" className="mt-2 text-xs text-navy/70">{searchNote}</p>}
            {searchError && <p role="alert" className="mt-2 text-sm text-red-700">{searchError}</p>}
            {hits && (hits.length === 0 ? <p className="mt-3 text-sm text-navy/65">No passages match.</p> : (
              <ul className="mt-3 space-y-2" aria-label="Search results">
                {hits.map((h, i) => (
                  <li key={i} className="rounded border border-line p-2 text-sm">
                    <Link href={`/library/${h.documentId}?page=${h.page}`} className="text-xs font-medium text-cobalt hover:underline">{h.title}, PDF page {h.page}</Link>
                    {h.match === "meaning" && <span className="ml-2 rounded bg-soft px-1.5 py-0.5 text-[11px] text-navy/70">similar meaning</span>}
                    <p className="mt-0.5 text-navy/85"><Headline text={h.headline} /></p>
                  </li>
                ))}
              </ul>
            ))}
          </section>

          <section aria-labelledby="lib-ask-h" className="rounded-md border border-line bg-white p-4">
            <h2 id="lib-ask-h" className="text-sm font-semibold text-navy">Ask your PDFs</h2>
            <p className="mt-1 text-xs text-navy/65">Every quote is checked against the PDF text.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <label htmlFor="lib-question" className="sr-only">Your question</label>
              <input id="lib-question" className={`${field} flex-1`} value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && question.trim().length >= 5 && ask()} placeholder="e.g. What sample size did the authors use, and how did they justify it?" />
              <AiButton label="Ask" busyLabel="Reading..." busy={pending && which === "ask"} disabled={pending || question.trim().length < 5} onClick={ask} tone="primary" size="md" />
              <AiButton label={`Compare selected (${chosen.length})`} busyLabel="Comparing..." busy={pending && which === "compare"} disabled={pending || chosen.length < 2 || chosen.length > 4} onClick={compare} title="Select 2 to 4 PDFs" size="md" />
            </div>
            <AiModeSwitch value={aiMode} onChange={setAiMode} disabled={pending} className="mt-2" />
            <AiError message={aiError} className="mt-3" />
            {(answer || papers) && <AiLabel className="mt-3" note="Written by AI from your PDFs. Each quote was found in the PDF text, but the wording around it is AI's, so check it before you use it." />}
            {answer && <AnswerView result={answer.result} canSend={canSend} />}
            {answer && answer.result.found && <div className="mt-3"><SaveNoteButton key={answer.question + answer.result.points.length} input={{ kind: "answer", question: answer.question, result: answer.result }} /></div>}
            {papers && <CompareView papers={papers} canSend={canSend} />}
            {papers && <div className="mt-3 flex flex-wrap items-start gap-2"><SaveNoteButton key={papers.map((p) => p.documentId).join()} input={{ kind: "comparison", papers }} /><DownloadCsvButton papers={papers} /></div>}
          </section>
        </>
      )}
    </div>
  );
}
