"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BookOpenCheck, CheckSquare, Send, RotateCw, ChevronDown, ChevronLeft, ChevronRight, Download, ExternalLink, FolderPlus, LockOpen, MoreHorizontal, Search, SlidersHorizontal, Table2, X } from "lucide-react";
import { send as sendEvent } from "@/components/analytics/tracker";
import { countSendDuplicates, createProjectForSaving, getLiteratureContext, getSaveTargets, saveWorksToStudy, startSearchSend, type LiteratureContext } from "@/app/literature/actions";
import { logSearch } from "@/app/studies/[id]/screening/actions";
import { ARTICLE_TYPES, COUNTRY_FILTERS, PUBMED_STUDY_TYPES, SOURCE_INFO, SOURCE_ORDER, defaultDbs, infoFor, isRanked, type LitSource, type SearchResult, type SearchSource, type Work } from "@/lib/literature/types";
import { EVIDENCE_COLUMNS, evidenceCsv, evidenceDoc, evidenceRowFor, workToRef, worksToCsv, type EvidenceRow } from "@/lib/literature/convert";
import { writeRis } from "@/lib/refs/ris";
import { writeBibtex } from "@/lib/refs/bibtex";
import { writeEndnoteXml } from "@/lib/refs/endnote";
import { normalizeDoi, personToString } from "@/lib/refs/model";
import { EMPTY, apiQuery, chaseForm, chosenDbs, limitsText, typedText, externalSearches, logEntries, typeLabels, inProject, pageCount, sameWork, searchFromUrl, searchToUrl, type Chase, type Form, type Snapshot } from "@/lib/literature/explorer-state";
import { PageError, RANKED_TOP, SEND_MAX, SEND_PAGE_SIZE, collectSearch, dedupeForSend, saveInBatches, sendCollectionName, sendSummary, type SendTally } from "@/lib/literature/send-search";
import { Hint } from "@/components/ds/hint";
import { Container } from "@/components/ds/layout";
import { FullText } from "@/components/literature/full-text";
import { QuestionSearch, type QuestionRun } from "@/components/literature/question-search";
import { ambiguousTerm, withMeaning } from "@/lib/literature/abbreviations";
import { MAX_KEYWORDS } from "@/lib/literature/question-query";
import { getLibraryAccess, pdfsInLibraryForDois, savePdfFromDoi } from "@/app/library/actions";
import { createPdfQueue, pdfSummaryText, type PdfCandidate, type PdfQueueState } from "@/lib/literature/save-pdfs";
import { LogoLoader } from "@/components/brand/logo-loader";
import { ButtonLogo } from "@/components/brand/button-logo";
import Link from "next/link";
import { useSignIn } from "@/components/auth/use-sign-in";

const ADVANCED_EXAMPLE = '("Cataract"[MeSH] OR cataract*[tiab]) AND (prevalence[tiab] OR "Prevalence"[MeSH])';

const SELECTION_KEY = "toprot.literature.selection.v1";

/** Where to send a search that failed: all databases, and the closest single database. */
const RANKED_TEXT = "Semantic Scholar and Crossref count every paper that matches any of the words, so their totals are not the number of records the search found. OpenAlex matches a plain question by meaning and gives its closest papers, up to 50. These results are shown most relevant first, and they are logged to Screening without a count.";
const NEAREST: Record<LitSource, LitSource> = { pubmed: "europepmc", europepmc: "pubmed", openalex: "pubmed", semanticscholar: "openalex", crossref: "openalex" };
const alternativesTo = (s: SearchSource): SearchSource[] => (s === "all" ? [] : ["all", NEAREST[s]]);
/** The most records the server saves in one request. Larger selections are sent in turn. */
const SAVE_BATCH = 25;

function download(name: string, content: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const input = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20 disabled:bg-paper disabled:text-navy/40";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

function authorLine(w: Work) {
  const names = w.authors.map(personToString);
  if (!names.length) return "No authors listed";
  return names.length > 6 ? `${names.slice(0, 6).join("; ")}; and ${names.length - 6} more` : names.join("; ");
}

function citationLine(w: Work) {
  const vol = w.volume ? `${w.volume}${w.issue ? `(${w.issue})` : ""}` : "";
  return [w.journal, w.year, [vol, w.pages].filter(Boolean).join(":")].filter(Boolean).join(". ");
}

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(""));

/** The headline over the search and the topics under it, on the page a visitor sees. */
export type ExplorerTop = { title: string; accent: string; lead: string; examples: string[] };

/**
 * `s2Key`: whether a Semantic Scholar key is configured, which decides whether it is in the default set of databases. With `top`, the
 * search opens the page: a large headline, one box, example topics, and the sources and filters folded. `searching`: the address already
 * holds a search, so the opening starts in its smaller form.
 */
export function LiteratureExplorer({ s2Key = false, top, searching = false }: { s2Key?: boolean; top?: ExplorerTop; searching?: boolean }) {
  const defaults = defaultDbs(s2Key);
  const [source, setSource] = useState<SearchSource>("all");
  const [form, setForm] = useState<Form>(EMPTY);
  const [result, setResult] = useState<SearchResult | null>(null);
  /** The search and project the result on screen came from. */
  const [shown, setShown] = useState<Snapshot | null>(null);
  const [shownStudy, setShownStudy] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The search that failed, so it can be run again or on another database. */
  const [failed, setFailed] = useState<{ snap: Snapshot; page: number; status: number } | null>(null);
  const [selected, setSelected] = useState<Map<string, Work>>(new Map());
  const [abstracts, setAbstracts] = useState<Record<string, string | null | "loading">>({});
  const [studies, setStudies] = useState<{ id: string; title: string }[]>([]);
  /** null until known. Signed-out visitors sign in over the page when they choose Save, and the save panel opens once they have. */
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  /** Asks the server again whether someone is signed in and where they can save, after signing in over the page. */
  const [targetsTick, setTargetsTick] = useState(0);
  /** A question typed before signing in to build a search from it, when the sign-in left the page (Google, Microsoft). */
  const [resumeQuestion, setResumeQuestion] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [studyId, setStudyId] = useState("");
  /** The user's library link prefix, for "Open via my library". */
  const [proxyPrefix, setProxyPrefix] = useState<string | null>(null);
  /** PDFs already in the user's library, by normalised DOI, so a saved paper shows "PDF in your library" after a reload too. */
  const [libraryPdfs, setLibraryPdfs] = useState<Record<string, string>>({});
  /** The project named in the address, when the explorer was opened from one. */
  const [fromStudy, setFromStudy] = useState("");
  const [context, setContext] = useState<LiteratureContext>({ collections: [], reviewCollectionIds: [], have: [] });
  const [collectionId, setCollectionId] = useState("");
  const [saving, setSaving] = useState(false);
  const [logMsg, setLogMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [alsoEvidence, setAlsoEvidence] = useState(true);
  const [alsoPdfs, setAlsoPdfs] = useState(false);
  // Free PDFs download in the background after a save, with their own progress line, so Save is free again at once.
  const pdfQueue = useRef<ReturnType<typeof createPdfQueue> | null>(null);
  const [pdfRun, setPdfRun] = useState<PdfQueueState | null>(null);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string; studyId?: string; evidence?: boolean } | null>(null);
  const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
  const [chase, setChase] = useState<Chase | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** Whether a search has run. The opening then makes room for the results, and stays that way. */
  const [searched, setSearched] = useState(searching);
  /** Which result shows its extra actions on a phone, and which panel of the selection bar is open. */
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const [panel, setPanel] = useState<"export" | "save" | null>(null);
  const auth = useSignIn<{ save?: boolean; question?: string }>("literature", (kept) => {
    if (kept?.save) setPanel("save");
    if (kept?.question) setResumeQuestion(kept.question);
  });
  /** Sending the whole search to Screening: whether the panel is open, and the send under way or just finished. */
  const [sendOpen, setSendOpen] = useState(false);
  const [send, setSend] = useState<{ busy: boolean; ok: boolean; text: string; studyId?: string; collectionId?: string; collectionName?: string; reviewNote?: string; tally?: SendTally; remaining?: Work[] } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** The project searches are run from: the one in the address or picked here, never the one Save starts on by default. */
  const studyRef = useRef("");
  const picked = useRef(false);
  const restored = useRef(false);
  /** The search last run, which is the one on screen. */
  const lastSnap = useRef<Snapshot>({ source: "all", form: EMPTY, chase: null });
  /** The queries "Start from a question" drafted this visit, so the log can say whether the researcher changed one before running it. */
  const drafts = useRef(new Set<string>());
  const info = infoFor(source);

  /** Runs a search and, unless told not to, records it in the address bar (a new entry for a new search, the same entry for paging). */
  const runSnap = useCallback(async (snap: Snapshot, page: number, history: "push" | "replace" | "none") => {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setLoading(true); setError(null); setSearched(true);
    const q = apiQuery(snap, page, 20, defaults);
    if (snap.source === "all" && studyRef.current && !snap.form.ownOrder) q.set("study", studyRef.current);
    lastSnap.current = snap;
    if (history !== "none") {
      const url = `${window.location.pathname}?${searchToUrl(snap, page, studyRef.current)}`;
      if (history === "push") window.history.pushState(null, "", url); else window.history.replaceState(null, "", url);
    }
    try {
      const res = await fetch(`/api/literature/search?${q}`, { signal: ctl.signal });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "The search failed."); setFailed({ snap, page, status: res.status }); setResult(null); }
      else { setFailed(null); setShown(snap); setShownStudy(studyRef.current); setResult(data as SearchResult); sendEvent({ e: "literature_search", p: window.location.pathname }); }
    } catch (e) {
      if ((e as Error).name !== "AbortError") { setError("Could not reach the search service. Check your connection and try again."); setFailed({ snap, page, status: 0 }); setResult(null); }
    } finally {
      if (abortRef.current === ctl) setLoading(false);
    }
  }, [defaults]);

  const run = (page: number, history: "push" | "replace" = "push", chaseNow: Chase | null = chase) => runSnap({ source, form, chase: chaseNow }, page, history);

  /** Puts the search held in the address bar on screen, and runs it when there is one. */
  const restore = useCallback((search: string) => {
    const u = searchFromUrl(search);
    if (u.study) { studyRef.current = u.study; picked.current = true; }
    setSource(u.snap.source); setForm(u.snap.form); setChase(u.snap.chase);
    if (u.hasSearch) void runSnap(u.snap, u.page, "none");
    else { abortRef.current?.abort(); setResult(null); setError(null); }
    return u;
  }, [runSnap]);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const u = restore(window.location.search);
    // The address and the saved selection exist only in the browser, so they are read once after the page loads.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (u.study) setFromStudy(u.study);
    let restoredCount = 0;
    try {
      const saved = JSON.parse(localStorage.getItem(SELECTION_KEY) ?? "[]") as Work[];
      const valid = Array.isArray(saved) ? saved.filter((w) => w && typeof w.id === "string" && typeof w.title === "string") : [];
      restoredCount = valid.length;
      if (valid.length) setSelected(new Map(valid.map((w) => [w.id, w])));
    } catch { /* storage unavailable */ }
    // Back from logging in to save: open the save panel again, and take the marker out of the address.
    const q = new URLSearchParams(window.location.search);
    if (q.get("save") === "1") {
      q.delete("save");
      window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
      if (restoredCount) setPanel("save");
    }
  }, [restore]);

  useEffect(() => {
    let live = true;
    getSaveTargets().then(({ signedIn: inNow, studies: st }) => {
      if (!live) return;
      const wanted = new URLSearchParams(window.location.search).get("study") ?? "";
      setSignedIn(inNow);
      setStudies(st);
      const known = st.some((x) => x.id === wanted);
      if (!known) { picked.current = false; studyRef.current = ""; }
      setStudyId(known ? wanted : st[0]?.id ?? "");
      if (inNow) getLibraryAccess().then((p) => { if (live) setProxyPrefix(p); }).catch(() => {});
    }).catch(() => {});
    const onPop = () => restore(window.location.search);
    window.addEventListener("popstate", onPop);
    return () => { live = false; window.removeEventListener("popstate", onPop); };
  }, [restore, targetsTick]);

  // Which papers on screen already have a PDF in the user's library (saved here, in References, or uploaded).
  useEffect(() => {
    if (signedIn !== true || !result) return;
    const dois = result.works.map((w) => w.doi).filter((d): d is string => !!d);
    if (!dois.length) return;
    let live = true;
    pdfsInLibraryForDois(dois).then((found) => {
      if (!live) return;
      // The answer replaces what was known for these papers, so a PDF deleted since stops showing.
      setLibraryPdfs((m) => {
        const next = { ...m };
        for (const d of dois) { const n = normalizeDoi(d); if (n) delete next[n]; }
        return { ...next, ...found };
      });
    }).catch(() => {});
    return () => { live = false; };
  }, [signedIn, result]);

  // The chosen project: keep it in the address, and load its collections and what it already holds.
  useEffect(() => {
    if (!studyId) return;
    if (picked.current) studyRef.current = studyId;
    const q = new URLSearchParams(window.location.search);
    if (picked.current && q.get("study") !== studyId) { q.set("study", studyId); window.history.replaceState(null, "", `${window.location.pathname}?${q}`); }
    let live = true;
    getLiteratureContext(studyId).then((c) => { if (live) { setContext(c); setCollectionId(c.collections.find((x) => c.reviewCollectionIds.includes(x.id))?.id ?? ""); } }).catch(() => {});
    return () => { live = false; };
  }, [studyId]);

  // The selection survives a reload or the phone closing the tab.
  useEffect(() => {
    if (!restored.current) return;
    try { if (selected.size) localStorage.setItem(SELECTION_KEY, JSON.stringify([...selected.values()].slice(0, 200))); else localStorage.removeItem(SELECTION_KEY); } catch { /* storage full or unavailable */ }
  }, [selected]);

  /** The question a search was built from, for its log note. Whether it was edited is unknown after a reload (the drafts are gone). */
  const originOf = (snap: Snapshot) => snap.form.question.trim()
    ? { question: snap.form.question.trim(), edited: drafts.current.size ? !drafts.current.has(typedText(snap)) : null }
    : undefined;

  /** Runs a query built from a plain question: PubMed's advanced query with MeSH, or the free-text version on all databases. */
  const runQuestion = (r: QuestionRun) => {
    drafts.current.add(r.drafted);
    const base: Form = { ...form, question: r.question, title: "", author: "", journal: "", doi: "", articleType: "", studyType: "", country: "", excludeRetracted: false };
    const f: Form = r.target === "pubmed" ? { ...base, advanced: true, query: r.text, keywords: "" } : { ...base, advanced: false, query: "", keywords: r.text };
    const src: SearchSource = r.target === "pubmed" ? "pubmed" : "all";
    setSource(src); setForm(f); setChase(null);
    void runSnap({ source: src, form: f, chase: null }, 1, "push");
  };

  /** Records this search in a project's search log: the query as the source ran it, the limits, today's date and the hit count. */
  async function logThis() {
    if (!result || !studyId) return;
    const limits = limitsText(lastSnap.current);
    const typed = typedText(lastSnap.current);
    const chase = lastSnap.current.chase;
    setLogMsg(null);
    const entries = logEntries(result, typed, !!chase, undefined, originOf(lastSnap.current));
    let logged = 0, failure = "";
    for (const e of entries) {
      const r = await logSearch(studyId, { source: e.name, kind: e.kind, query: e.query, filters: limits, resultsCount: e.total, recordsIdentified: e.identified, note: e.note });
      if (r.ok) logged++; else { failure = r.error; break; }
    }
    const unCounted = entries.filter((e) => e.total === null).map((e) => e.name);
    const countNote = unCounted.length ? ` ${unCounted.join(" and ")} ${unCounted.length === 1 ? "does" : "do"} not report a usable count, so enter the records you took from ${unCounted.length === 1 ? "it" : "them"} in Screening.` : "";
    if (failure && !logged) setLogMsg({ ok: false, text: failure });
    else if (entries.length > 1) setLogMsg({ ok: !failure, text: `Logged ${logged} of ${entries.length} ${chase ? "searches" : "database searches"} to the project's search log.${countNote}${failure ? ` ${failure}` : ""}` });
    else if (entries.length === 1 && entries[0].total !== null) setLogMsg({ ok: true, text: `Logged to the project's search log (${entries[0].total.toLocaleString("en-GB")} records found).` });
    else setLogMsg({ ok: true, text: `Logged to the project's search log.${countNote}` });
  }

  /** Saves records into the send's collection, reporting progress, and adds what it finds already in the project to the duplicates. */
  async function sendSave(items: Work[], sid: string, collectionId: string) {
    const out = await saveInBatches(items, (batch) => saveWorksToStudy(sid, batch.map((w) => ({ doi: w.doi, pmid: w.pmid, openalexId: w.openalexId, epmcId: w.epmcId, s2Id: w.s2Id, source: w.source, title: w.title })), { collectionId }), SAVE_BATCH,
      (done) => setSend((x) => x && { ...x, text: `Saving ${done} of ${items.length}...` }));
    return out;
  }

  /**
   * Sends every record of the search on screen (up to SEND_MAX) to the chosen project: pages through each database, logs the
   * search with the records taken from each, and saves the records, each paper once, into a new collection named after it.
   */
  async function sendWhole() {
    if (!result || !studyId || send?.busy) return;
    const sid = studyId;
    // The search on screen, which the form may have been changed from since.
    const snap = lastSnap.current;
    const { source, chase } = snap;
    const sources: LitSource[] = source === "all" ? (result.perSource ?? []).map((o) => o.source) : [source];
    setSend({ busy: true, ok: true, text: "Fetching the search..." });
    const got = await collectSearch(sources, async (s, page) => {
      let res: Response;
      try { res = await fetch(`/api/literature/search?${apiQuery(snap, page, SEND_PAGE_SIZE, defaults, source === "all" ? s : undefined)}`); }
      catch { throw new PageError("could not reach the search service", 0); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new PageError(String(data.error ?? `error ${res.status}`), res.status, typeof data.retryAfter === "number" ? data.retryAfter : undefined);
      return data as SearchResult;
    }, { onProgress: (n, of) => setSend({ busy: true, ok: true, text: `Fetched ${n} of ${of ?? "?"} records...` }) });
    if ("error" in got) { setSend({ busy: false, ok: false, text: got.error }); return; }

    const { unique, identified, duplicates } = dedupeForSend(got.fetched);
    const typed = typedText(snap);
    const name = sendCollectionName(source === "all" ? "All databases" : SOURCE_INFO[source].name, typed || chase?.title || "", new Date().toISOString().slice(0, 10));
    const fresh = source === "all"
      ? { source, total: 0, perSource: got.firsts.map((r, i) => ({ source: sources[i], total: r.total, ranked: r.ranked, sentQuery: r.sentQuery, notes: [] })) }
      : { source, total: got.firsts[0].total, ranked: got.firsts[0].ranked, sentQuery: got.firsts[0].sentQuery };
    const limits = limitsText(snap);
    const entries = logEntries(fresh, typed, !!chase, { counts: identified, collection: name }, originOf(snap));
    setSend({ busy: true, ok: true, text: "Logging the search..." });
    let start;
    try {
      start = await startSearchSend(sid, { name, otherMethods: !!chase, entries: entries.map((e) => ({ source: e.name, kind: e.kind, query: e.query, filters: limits, resultsCount: e.total, recordsIdentified: e.identified, note: e.note })) });
    } catch { start = { error: "Could not reach the server. Try again." }; }
    if (start.error || !start.collectionId) { setSend({ busy: false, ok: false, text: start.error ?? "Could not start the send." }); return; }
    const collectionId = start.collectionId, collectionName = start.collectionName ?? name;

    const saved = await sendSave(unique, sid, collectionId);
    const removedNow = duplicates + saved.inProject;
    const counted = await countSendDuplicates(sid, collectionId, removedNow).catch(() => ({ counted: false, error: "Could not update the duplicates removed." }));
    const tally: SendTally = { identified: Object.values(identified).reduce((a, b) => a + (b ?? 0), 0), crossDuplicates: duplicates, saved: saved.saved, inProject: saved.inProject, failed: saved.failed, notReached: saved.notReached, firstFailure: saved.firstFailure };
    const reviewNote = [
      start.reviewSet === "collections" ? `"${collectionName}" was added to the collections Screening screens.` : "",
      counted.counted ? "The duplicates were added to Screening's records removed before screening." : counted.error ?? "",
    ].filter(Boolean).join(" ");
    setSend({ busy: false, ok: !saved.failed && !saved.notReached && !saved.error, text: [sendSummary(tally, collectionName), saved.error ?? "", reviewNote].filter(Boolean).join(" "), studyId: sid, collectionId, collectionName, reviewNote, tally, remaining: saved.remaining });
    if (saved.saved) getLiteratureContext(sid).then((c) => setContext(c)).catch(() => {});
  }

  /** Tries the records a send could not save again, into the same collection. */
  async function resendRest() {
    if (!send?.remaining?.length || !send.collectionId || !send.studyId || !send.tally || send.busy) return;
    const { studyId: sid, collectionId, collectionName = "", tally: before, remaining } = send;
    setSend({ ...send, busy: true, text: "Saving..." });
    const saved = await sendSave(remaining, sid, collectionId);
    const counted = await countSendDuplicates(sid, collectionId, saved.inProject).catch(() => ({ counted: false, error: "Could not update the duplicates removed." }));
    const tally: SendTally = { ...before, saved: before.saved + saved.saved, inProject: before.inProject + saved.inProject, failed: saved.failed, notReached: saved.notReached, firstFailure: saved.firstFailure };
    const reviewNote = counted.error ?? send.reviewNote ?? "";
    setSend({ ...send, busy: false, ok: !saved.failed && !saved.notReached && !saved.error, text: [sendSummary(tally, collectionName), saved.error ?? "", reviewNote].filter(Boolean).join(" "), tally, remaining: saved.remaining });
    if (saved.saved) getLiteratureContext(sid).then((c) => setContext(c)).catch(() => {});
  }

  /** An example topic searches at once, on all databases and with nothing else filled in. */
  const searchExample = (keywords: string) => {
    const snap: Snapshot = { source: "all", form: { ...EMPTY, keywords }, chase: null };
    setSource(snap.source); setForm(snap.form); setChase(null);
    void runSnap(snap, 1, "push");
  };

  /** Runs the current search on another database (or all of them), as a new search. */
  const switchTo = (alt: SearchSource) => {
    const snap: Snapshot = { source: alt, form, chase: alt === "openalex" ? chase : null };
    setSource(alt); setChase(snap.chase);
    void runSnap(snap, 1, "push");
  };

  const pickStudy = (id: string) => { picked.current = true; setStudyId(id); };

  /** Runs the search on screen again with one change to it. */
  const rerun = (change: Partial<Form>) => {
    const snap: Snapshot = { ...lastSnap.current, form: { ...lastSnap.current.form, ...change } };
    setSource(snap.source); setForm(snap.form); setChase(snap.chase);
    void runSnap(snap, 1, "push");
  };

  /** Citation chasing: the papers that cite this one, or the papers it cites. Other search fields narrow the list further. */
  const startChase = (w: Work, mode: Chase["mode"]) => {
    if (!w.openalexId) return;
    const c: Chase = { mode, id: w.openalexId, title: w.title };
    // Citation chasing uses OpenAlex's citation links, so it runs there whichever database the paper came from, and starts from an
    // empty form: the search that found the paper would otherwise filter its citations and references too.
    const f = chaseForm(form);
    setSource("openalex"); setChase(c); setForm(f);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void runSnap({ source: "openalex", form: f, chase: c }, 1, "push");
  };

  /** The selected record that is the same paper as this one, from any source. */
  const selectedAs = (w: Work): Work | undefined => selected.get(w.id) ?? [...selected.values()].find((x) => sameWork(x, w));
  const toggle = (w: Work) => setSelected((m) => {
    const n = new Map(m);
    const match = n.get(w.id) ?? [...n.values()].find((x) => sameWork(x, w));
    if (match) n.delete(match.id); else n.set(w.id, w);
    return n;
  });
  const chosen = useMemo(() => [...selected.values()], [selected]);
  const refs = () => chosen.map(workToRef);

  async function showAbstract(w: Work) {
    if (w.abstract || !w.pmid) return;
    setAbstracts((a) => ({ ...a, [w.id]: "loading" }));
    try {
      const res = await fetch(`/api/literature/abstract?pmid=${w.pmid}`);
      const d = await res.json();
      setAbstracts((a) => ({ ...a, [w.id]: res.ok ? d.abstract : null }));
    } catch { setAbstracts((a) => ({ ...a, [w.id]: null })); }
  }

  /** Signed out: sign in over the page (the selection is kept in this browser), then the save panel opens. */
  function goLogIn() {
    auth.ask("to save these papers to a research project", { save: true }, () => { setTargetsTick((t) => t + 1); setPanel("save"); });
  }

  /** Signed in with no project yet: create one here, then save to it. */
  async function createAndPick() {
    if (!newTitle.trim()) return;
    setCreating(true); setSaveMsg(null);
    const r = await createProjectForSaving(newTitle).catch(() => ({ error: "Could not create the project. Try again." }) as { id?: string; title?: string; error?: string });
    setCreating(false);
    if (!r.id) { setSaveMsg({ ok: false, text: r.error ?? "Could not create the project." }); return; }
    setStudies([{ id: r.id, title: r.title ?? newTitle.trim() }]);
    picked.current = true;
    setStudyId(r.id);
    setNewTitle("");
  }

  /** Adds papers to the background PDF downloads, starting a new run when none is going. */
  function startPdfs(items: PdfCandidate[]) {
    if (!pdfQueue.current?.running) {
      pdfQueue.current = createPdfQueue(
        (doi, referenceId, sid) => savePdfFromDoi(doi, { studyId: sid, referenceId }),
        (st) => { setPdfRun(st); if (Object.keys(st.summary.ids).length) setLibraryPdfs((m) => ({ ...m, ...st.summary.ids })); },
      );
    }
    void pdfQueue.current.add(items);
  }

  /** Saves the selection in batches the server accepts, and reports the totals. Stops at the first error or rate limit. */
  async function save() {
    if (!studyId || !chosen.length) return;
    setSaving(true); setSaveMsg(null);
    const total = { saved: 0, skipped: 0, failed: [] as { reason: string }[], addedToEvidence: 0, evidenceError: "" };
    // Papers now in the project, for "Also save free PDFs to my library".
    const forPdfs: PdfCandidate[] = [];
    let error = "";
    try {
      for (let i = 0; i < chosen.length; i += SAVE_BATCH) {
        if (chosen.length > SAVE_BATCH) setSaveMsg({ ok: true, text: `Saving ${Math.min(i + SAVE_BATCH, chosen.length)} of ${chosen.length}...` });
        const batch = chosen.slice(i, i + SAVE_BATCH);
        const r = await saveWorksToStudy(studyId, batch.map((w) => ({ doi: w.doi, pmid: w.pmid, openalexId: w.openalexId, epmcId: w.epmcId, s2Id: w.s2Id, source: w.source, title: w.title })), { evidence: alsoEvidence, collectionId: collectionId || null });
        if (r.error) { error = r.error; break; }
        batch.forEach((w, k) => { const ref = r.referenceIds?.[k]; if (ref) forPdfs.push({ doi: w.doi, referenceId: ref, inLibrary: !!libraryPdfs[normalizeDoi(w.doi) ?? ""] }); });
        total.saved += r.saved; total.skipped += r.skipped.length; total.failed.push(...r.failed); total.addedToEvidence += r.addedToEvidence ?? 0;
        if (r.evidenceError) total.evidenceError = r.evidenceError;
        // A rate limit stops the server's batch; the rest would only fail the same way.
        if (r.saved + r.skipped.length + r.failed.length < batch.length) break;
      }
    } catch { error = "Could not reach the server. Try again."; }
    const reached = total.saved + total.skipped + total.failed.length;
    if (error && !reached) setSaveMsg({ ok: false, text: error });
    else {
      const parts = [
        `${total.saved} saved`, total.skipped ? `${total.skipped} already in the project` : "", total.failed.length ? `${total.failed.length} could not be saved (${total.failed[0].reason})` : "",
        reached < chosen.length ? `${chosen.length - reached} not tried` : "", total.addedToEvidence ? `${total.addedToEvidence} added to the evidence table` : "",
      ].filter(Boolean);
      const text = parts.join(", ") + "." + (total.evidenceError ? ` ${total.evidenceError}` : "") + (error ? ` ${error}` : "");
      const ok = !total.failed.length && !total.evidenceError && !error && reached === chosen.length;
      setSaveMsg({ ok, text, studyId, evidence: total.addedToEvidence > 0 });
      if (total.saved) getLiteratureContext(studyId).then((c) => setContext(c)).catch(() => {});
      if (alsoPdfs && forPdfs.length) startPdfs(forPdfs.map((c) => ({ ...c, studyId })));
    }
    setSaving(false);
  }

  const allOnPage = !!result?.works.length && result.works.every((w) => selectedAs(w));
  const togglePage = () => setSelected((m) => {
    const n = new Map(m);
    for (const w of result?.works ?? []) {
      const match = n.get(w.id) ?? [...n.values()].find((x) => sameWork(x, w));
      if (allOnPage) { if (match) n.delete(match.id); } else if (!match) n.set(w.id, w);
    }
    return n;
  });

  const addToEvidence = () => setEvidence((rows) => { const have = new Set(rows.map((r) => r.workId)); return [...rows, ...chosen.filter((w) => !have.has(w.id)).map(evidenceRowFor)]; });
  const setCell = (i: number, id: string, v: string) => setEvidence((rows) => rows.map((r, j) => (j === i ? { ...r, [id]: v } : r)));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const advanced = source === "pubmed" && form.advanced;
  const canFullText = source === "europepmc" || (source === "all" && chosenDbs(form.dbs, defaults).includes("europepmc"));
  // Folded fields and filters that are set, counted on the button that opens them on a phone.
  const activeFilters = [
    ...(advanced ? [] : [form.title, form.author, form.journal, form.doi].map((v) => !!v.trim())),
    !!(form.yearFrom || form.yearTo), form.openAccess && info.filters.openAccess, canFullText && form.fullText,
    info.filters.studyType ? !!form.studyType : info.filters.articleType && !!form.articleType,
    source === "all" && !!form.dbs,
    source === "openalex" && !!form.country, source === "openalex" && form.excludeRetracted, form.sort !== "relevance",
    // On the visitor's page the source tabs are folded too.
    !!top && source !== "all",
  ].filter(Boolean).length;
  const typeOptions = source === "openalex" ? ARTICLE_TYPES.openalex : source === "crossref" ? ARTICLE_TYPES.crossref : [];
  const pages = result ? pageCount(result) : 1;
  const failedDbs = result?.perSource?.filter((o) => o.error).map((o) => SOURCE_INFO[o.source].name) ?? [];
  const sendBlocked = !studyId ? "Choose a project first."
    : failedDbs.length ? `${failedDbs.join(" and ")} could not be searched just now. Search again before sending the whole search, so the log covers every database.`
    : !result?.works.length ? "This search found no records to send." : "";
  const links = externalSearches(form);
  // The search on screen, kept with its result so the choice of meaning is about what was searched, not what is being typed.
  const unclear = useMemo(() => (result && shown && !shown.form.advanced && !shown.chase ? ambiguousTerm(shown.form.keywords, result.works) : null), [result, shown]);
  const orderedFor = studies.find((x) => x.id === shownStudy)?.title;

  const submit = (e: FormEvent) => { e.preventDefault(); setFiltersOpen(false); void run(1); };
  const sourceTabs = (
    <div role="tablist" aria-label="Source" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap">
      {(["all", ...SOURCE_ORDER] as SearchSource[]).map((s) => (
        <button key={s} type="button" role="tab" aria-selected={source === s} onClick={() => {
            const nextChase = s === "openalex" ? chase : null;
            setSource(s); setResult(null); setError(null); setFailed(null); setChase(nextChase);
            window.history.replaceState(null, "", `${window.location.pathname}?${searchToUrl({ source: s, form, chase: nextChase }, 1, studyRef.current)}`);
          }}
          className={`shrink-0 rounded-md border px-4 py-2 text-sm font-medium ${source === s ? "border-cobalt bg-cobalt text-white" : "border-navy/25 bg-white text-navy hover:border-cobalt"}`}>
          {s === "all" ? "All" : SOURCE_INFO[s].name}
        </button>
      ))}
    </div>
  );
  const blurb = <p className="mt-2 text-sm text-navy/70">{info.blurb}</p>;
  const advancedToggle = source === "pubmed" && (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
      <label className="flex items-center gap-2 text-sm font-medium text-navy">
        <input type="checkbox" checked={form.advanced} onChange={(e) => set("advanced", e.target.checked)} /> Advanced query (PubMed syntax)
      </label>
      <Hint label={form.advanced ? "Advanced query" : "Keywords"}>{form.advanced
        ? <>Sent to PubMed exactly as typed: MeSH, field tags, quotes, brackets and truncation all work. You can paste a strategy built in PubMed&apos;s Advanced Search. The year, study type and free full text filters are added with AND.</>
        : <>Keywords keep quotes, brackets, AND, OR, NOT and *. Use the advanced query for MeSH and field tags.</>}</Hint>
    </div>
  );
  const queryBox = <textarea id="lit-query" rows={4} spellCheck={false} className={`${input} font-mono`} value={form.query} onChange={(e) => set("query", e.target.value)} maxLength={4000} placeholder={ADVANCED_EXAMPLE} />;
  const fields = (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {!advanced && ([["title", "Title words"], ["author", source === "pubmed" ? "Author (Surname Initials)" : "Author"], ["journal", "Journal"], ["doi", "DOI"]] as const).map(([k, label]) => (
          <div key={k} className="min-w-0">
            <label htmlFor={`lit-${k}`} className="block text-xs font-medium text-navy/70">{label}</label>
            <input id={`lit-${k}`} className={input} value={form[k]} onChange={(e) => set(k, e.target.value)} maxLength={200} />
          </div>
        ))}
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <div><label htmlFor="lit-from" className="block text-xs font-medium text-navy/70">Year from</label><input id="lit-from" inputMode="numeric" className={input} value={form.yearFrom} onChange={(e) => set("yearFrom", e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
          <div><label htmlFor="lit-to" className="block text-xs font-medium text-navy/70">Year to</label><input id="lit-to" inputMode="numeric" className={input} value={form.yearTo} onChange={(e) => set("yearTo", e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>
        </div>
        {source === "all" && (
          <fieldset className="min-w-0 sm:col-span-2 lg:col-span-3">
            <legend className="block text-xs font-medium text-navy/70">Databases</legend>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {SOURCE_ORDER.map((d) => {
                const on = chosenDbs(form.dbs, defaults).includes(d);
                return (
                  <label key={d} className="flex items-center gap-2 text-sm text-navy">
                    <input type="checkbox" checked={on} onChange={() => { const now = chosenDbs(form.dbs, defaults); const next = on ? now.filter((x) => x !== d) : [...now, d]; if (next.length) set("dbs", SOURCE_ORDER.filter((x) => next.includes(x)).join(",")); }} /> {SOURCE_INFO[d].name}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {info.filters.studyType ? (
          <div><label htmlFor="lit-study" className="block text-xs font-medium text-navy/70">Study type (assigned by PubMed)</label>
            <select id="lit-study" className={input} value={form.studyType} onChange={(e) => set("studyType", e.target.value)}><option value="">Any</option>{PUBMED_STUDY_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        ) : info.filters.articleType && (
          <div><label htmlFor="lit-type" className="block text-xs font-medium text-navy/70">Work type</label>
            <select id="lit-type" className={input} value={form.articleType} onChange={(e) => set("articleType", e.target.value)}><option value="">Any</option>{typeOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        )}
        {source === "openalex" && (
          <div><label htmlFor="lit-country" className="block text-xs font-medium text-navy/70">Author country</label>
            <select id="lit-country" className={input} value={form.country} onChange={(e) => set("country", e.target.value)}><option value="">Any</option>{COUNTRY_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        )}
        {info.filters.sort && (
          <div><label htmlFor="lit-sort" className="block text-xs font-medium text-navy/70">Sort by</label>
            <select id="lit-sort" className={input} value={form.sort} onChange={(e) => set("sort", e.target.value)}><option value="relevance">Relevance</option>{info.filters.newest && <option value="newest">Newest first</option>}{info.filters.cited && <option value="cited">Most cited</option>}</select></div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <label className={`flex items-center gap-2 text-sm ${info.filters.openAccess ? "text-navy" : "text-navy/40"}`} title={info.filters.openAccess ? undefined : `${info.name} does not record open access reliably`}>
          <input type="checkbox" disabled={!info.filters.openAccess} checked={form.openAccess && info.filters.openAccess} onChange={(e) => set("openAccess", e.target.checked)} /> Open access only
        </label>
        {canFullText && <label className="flex items-center gap-2 text-sm text-navy"><input type="checkbox" checked={form.fullText} onChange={(e) => set("fullText", e.target.checked)} /> Search full texts in Europe PMC</label>}
        {source === "openalex" && <label className="flex items-center gap-2 text-sm text-navy"><input type="checkbox" checked={form.excludeRetracted} onChange={(e) => set("excludeRetracted", e.target.checked)} /> Leave out retracted papers</label>}
      </div>
    </>
  );
  const fromQuestion = (source === "all" || source === "pubmed") && <QuestionSearch signedIn={signedIn} onRun={runQuestion} resumeQuestion={resumeQuestion}
    onSignIn={(question, then) => auth.ask("to build a search from your question", { question }, () => { setTargetsTick((t) => t + 1); setSignedIn(true); then(); })} />;
  const filtersButton = (look: string, label: string) => (
    <button type="button" aria-expanded={filtersOpen} aria-controls="lit-filters" onClick={() => setFiltersOpen((o) => !o)} className={look}>
      <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> {label}{activeFilters ? ` (${activeFilters})` : ""}
      <ChevronDown className={`h-4 w-4 transition-transform ${filtersOpen ? "rotate-180" : ""}`} aria-hidden="true" />
    </button>
  );
  const searchIcon = loading ? <ButtonLogo variant="dark" /> : <Search className="h-4 w-4" aria-hidden="true" />;
  const searchText = loading ? "Searching..." : "Search";

  const results = (
    <>
      {form.question.trim() && !chase && (
        <p className="mt-2 flex items-start gap-1 text-xs text-navy/70">
          <span className="min-w-0 flex-1">From your question: <span className="text-navy">{form.question}</span></span>
          <button type="button" onClick={() => set("question", "")} aria-label="Remove the question from this search" className="-m-1 rounded p-1 text-navy/50 hover:text-navy"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
        </p>
      )}
      {chase && source === "openalex" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-cobalt/40 bg-soft/50 p-3 text-sm text-navy">
          <span className="min-w-0 flex-1">{chase.mode === "citing" ? "Papers that cite" : "Papers cited by"}: <span className="font-medium">{chase.title}</span>. Other fields above narrow this list.</span>
          <button type="button" className={btn} onClick={() => { setChase(null); setResult(null); window.history.replaceState(null, "", `${window.location.pathname}?${searchToUrl({ source, form, chase: null }, 1, studyRef.current)}`); }}>Clear</button>
        </div>
      )}

      {/* While a search runs, the animated logo takes the place of the results (old results would look like the answer). */}
      {loading && (
        <div className="flex flex-col items-center gap-2 py-12">
          <LogoLoader size={48} label={`Searching ${source === "all" ? "all databases" : info.name}`} />
          <p aria-hidden="true" className="type-caption">Searching {source === "all" ? "all databases" : info.name}</p>
        </div>
      )}

      <div aria-live="polite" className="mt-4">
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p>{error}</p>
            {failed && failed.status !== 400 && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={`${btn} bg-white`} disabled={loading} onClick={() => void runSnap(failed.snap, failed.page, "none")}><RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> Try again</button>
                {alternativesTo(failed.snap.source).map((alt) => (
                  <button key={alt} type="button" className={`${btn} bg-white`} disabled={loading} onClick={() => switchTo(alt)}>Search {alt === "all" ? "all databases" : SOURCE_INFO[alt].name} instead</button>
                ))}
              </div>
            )}
          </div>
        )}
        {!loading && result && !error && (
          <>
            {result.perSource ? (
              <>
                <p className="text-sm text-navy/70">{result.works.length} {result.works.length === 1 ? "paper" : "papers"} on page {result.page} of {pages.toLocaleString("en-GB")}, duplicates merged.</p>
                <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-navy/70">
                  {result.perSource.map((o) => (
                    <li key={o.source} title={o.error}>
                      {o.webUrl ? <a href={o.webUrl} target="_blank" rel="noopener noreferrer" className="underline">{SOURCE_INFO[o.source].name}</a> : SOURCE_INFO[o.source].name}{" "}
                      {o.error ? (
                        <span className="text-navy/50">
                          {o.errorStatus === 429 ? "busy" : "unavailable"} ·{" "}
                          <button type="button" className="text-cobalt underline disabled:opacity-50" disabled={loading} onClick={() => void runSnap({ source, form, chase }, result.page, "none")}>try again</button>
                        </span>
                      ) : isRanked(o) ? "ranked" : o.total.toLocaleString("en-GB")}
                    </li>
                  ))}
                </ul>
                {result.perSource.some((o) => !o.error && isRanked(o)) && <Hint label="Why “ranked”" className="mt-1">{RANKED_TEXT}</Hint>}
                {result.perSource.some((o) => o.notes.length) && (
                  <details className="mt-1 text-xs text-navy/60">
                    <summary className="cursor-pointer">Notes from the databases</summary>
                    {result.perSource.flatMap((o) => o.notes.map((n) => <p key={o.source + n} className="mt-1">{SOURCE_INFO[o.source].name}: {n}</p>))}
                  </details>
                )}
              </>
            ) : (
              result.source !== "all" && isRanked(result) ? (
                <div className="flex flex-wrap items-center gap-x-3 text-sm text-navy/70">
                  <span>Results from {SOURCE_INFO[result.source].name}, most relevant first. Showing page {result.page} of {pages.toLocaleString("en-GB")}.</span>
                  <Hint label="No match count">{RANKED_TEXT}</Hint>
                </div>
              ) : (
                <p className="text-sm text-navy/70">
                  {result.total.toLocaleString("en-GB")} {result.total === 1 ? "result" : "results"} from {info.name}. Showing page {result.page} of {pages.toLocaleString("en-GB")}.
                  {result.total > result.pageSize * pages && " Only these pages can be paged through here. Narrow the search, or open it on the database's website, to see the rest."}
                </p>
              )
            )}
            {unclear && (
              <div className="mt-3 rounded-lg border border-cobalt/40 bg-soft/50 p-3 text-sm text-navy">
                <p>{unclear.term} has more than one meaning in these papers. Which do you mean?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {unclear.meanings.map((m) => (
                    <button key={m.phrase} type="button" disabled={loading} className={`${btn} bg-white`} onClick={() => rerun({ keywords: withMeaning(shown!.form.keywords, unclear.term, m.phrase).slice(0, MAX_KEYWORDS) })}>{m.phrase}</button>
                  ))}
                </div>
              </div>
            )}
            {result.forProject && (
              <p className="mt-1 text-sm text-navy/70">Ordered for {orderedFor ? <span className="text-navy">{orderedFor}</span> : "your project"}. <button type="button" className="text-cobalt underline" disabled={loading} onClick={() => rerun({ ownOrder: true })}>Order by the search only</button></p>
            )}
            {!result.forProject && result.perSource && shown?.form.ownOrder && shown.form.sort === "relevance" && orderedFor && (
              <p className="mt-1 text-sm text-navy/70">Ordered by the search only. <button type="button" className="text-cobalt underline" disabled={loading} onClick={() => rerun({ ownOrder: false })}>Order for your project</button></p>
            )}
            {result.searchedAs && <p className="mt-1 text-sm text-navy/70">Searched as: <span className="text-navy">{result.searchedAs}</span></p>}
            {result.notes.map((n) => <p key={n} className="mt-1 text-xs text-navy/60">{n}</p>)}
            {result.queryTranslation && (
              <details className="mt-2 text-xs text-navy/70">
                <summary className="cursor-pointer">How {info.name} read this search</summary>
                <p className="mt-1 break-words rounded bg-paper p-2 font-mono text-navy/80">{result.queryTranslation}</p>
              </details>
            )}
            {result.webUrl && <p className="mt-1 text-xs"><a href={result.webUrl} target="_blank" rel="noopener noreferrer" className="text-cobalt underline">Open this search on the {info.name} website</a></p>}
            {links.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-navy/70">
                <span>Also search African and regional indexes:</span>
                {links.map((l) => <a key={l.name} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-cobalt underline">{l.name}<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>)}
                <Hint label="About these">These databases have no public search interface for other sites, so the search opens on their own website. Log it in Screening by hand if you use it for a review.</Hint>
              </div>
            )}
            {studies.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <label htmlFor="lit-log-study" className="text-navy/70">For a review, record this search in</label>
                <select id="lit-log-study" className="rounded border border-navy/25 bg-white px-2 py-1 text-xs text-navy" value={studyId} onChange={(e) => pickStudy(e.target.value)}>{studies.map((st) => <option key={st.id} value={st.id}>{st.title}</option>)}</select>
                <button type="button" className={btn} onClick={() => void logThis()}>Log this search</button>
                <button type="button" className={btn} aria-expanded={sendOpen} aria-controls="lit-send" onClick={() => setSendOpen((o) => !o)}><Send className="h-3.5 w-3.5" aria-hidden="true" /> Send whole search to Screening</button>
                {logMsg && <span role="status" className={logMsg.ok ? "text-teal-ink" : "text-red-700"}>{logMsg.text}</span>}
              </div>
            )}
            {studies.length > 0 && sendOpen && (
              <div id="lit-send" className="mt-2 rounded-lg border border-line bg-white p-3 text-sm text-navy">
                {sendBlocked ? <p className="text-navy/70">{sendBlocked}</p> : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 basis-64">Every record of this search, up to {SEND_MAX.toLocaleString("en-GB")}, goes to {studies.find((st) => st.id === studyId)?.title ?? "the project"} as a new collection, and the search is logged.</span>
                    <Hint label="How it counts">
                      Each record is fetched again from its database and saved as if ticked. A paper found by several databases is added once, and one already in the project is not added again; both count as duplicates removed. Each database is logged with the records taken from it as records identified. Semantic Scholar and Crossref do not count their matches, so their top {RANKED_TOP} by relevance are taken, and the log says so. When Screening screens all of the project&apos;s references, the duplicates are added to its records removed before screening.
                    </Hint>
                    <button type="button" disabled={!!send?.busy} onClick={() => void sendWhole()} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50"><Send className="h-3.5 w-3.5" aria-hidden="true" /> {send?.busy ? "Sending..." : "Send"}</button>
                  </div>
                )}
                {send && (
                  <div role="status" className={`mt-2 ${send.busy ? "text-navy/70" : send.ok ? "text-teal-ink" : "text-red-700"}`}>
                    {send.text}
                    {!send.busy && send.studyId && <> <Link href={`/studies/${send.studyId}/screening`} className="text-cobalt underline">Open Screening</Link></>}
                    {!send.busy && !!send.remaining?.length && <> <button type="button" className="text-cobalt underline" onClick={() => void resendRest()}>Try the {send.remaining.length} again</button></>}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {!loading && result && result.works.length === 0 && !error && <p className="mt-4 rounded-lg border border-dashed border-navy/25 p-6 text-center text-sm text-navy/65">No records matched. Try fewer or broader terms.</p>}

      {!loading && result && result.works.length > 0 && (
        <div className="mt-3">
          <button type="button" className={btn} onClick={togglePage}><CheckSquare className="h-3.5 w-3.5" aria-hidden="true" /> {allOnPage ? "Unselect this page" : "Select all on this page"}</button>
        </div>
      )}

      <ul className="mt-3 space-y-3">
        {!loading && result?.works.map((w) => {
          const match = selectedAs(w);
          const have = studyId && inProject(w, context.have);
          const abs = w.abstract ?? (typeof abstracts[w.id] === "string" && abstracts[w.id] !== "loading" ? (abstracts[w.id] as string) : undefined);
          const canShowAbstract = !w.abstract && !!w.pmid && abs === undefined && abstracts[w.id] !== null;
          const hasMore = !!w.openalexId || canShowAbstract || !!w.doi;
          return (
            <li key={w.id} className="rounded-lg border border-line bg-white p-4">
              <div className="flex items-start gap-3">
                <input type="checkbox" className="mt-1.5 h-4 w-4 shrink-0" aria-label={`Select: ${w.title}`} checked={!!match} onChange={() => toggle(w)} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-navy">{w.landingUrl ? <a href={w.landingUrl} target="_blank" rel="noopener noreferrer" className="hover:text-cobalt">{w.title}</a> : w.title}</h3>
                  <p className="mt-1 text-sm text-navy/75">{authorLine(w)}</p>
                  <p className="text-sm text-navy/65">{citationLine(w) || "No journal details supplied"}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {have && <span className="rounded-full bg-teal/15 px-2 py-0.5 font-semibold text-teal-ink" title="This paper is already in the chosen project's references.">In project</span>}
                    {match && match.source !== w.source && <span className="text-navy/60">Selected from {SOURCE_INFO[match.source].name}</span>}
                    {source === "all" && w.foundIn && <span className="text-navy/60">Found in {w.foundIn.map((f) => SOURCE_INFO[f].name).join(", ")}</span>}
                    {w.isRetracted && <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-800" title={`${SOURCE_INFO[w.source].name} records this paper as retracted. Check the publisher's notice before citing it.`}>Retracted</span>}
                    {typeLabels(w).map((t) => <span key={t} className="rounded-full bg-soft px-2 py-0.5 text-cobalt-dark">{t}</span>)}
                    {w.citedBy != null && <span className="text-navy/60">Cited by {w.citedBy.toLocaleString("en-GB")}</span>}
                    {w.doi && <a href={`https://doi.org/${w.doi}`} target="_blank" rel="noopener noreferrer" className="text-navy/60 underline">DOI {w.doi}</a>}
                    {w.pmid && <a href={`https://pubmed.ncbi.nlm.nih.gov/${w.pmid}/`} target="_blank" rel="noopener noreferrer" className="text-navy/60 underline">PMID {w.pmid}</a>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {w.landingUrl && <a href={w.landingUrl} target="_blank" rel="noopener noreferrer" className={btn}><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open original</a>}
                    {w.openAccess?.isOa && w.openAccess.url && <a href={w.openAccess.url} target="_blank" rel="noopener noreferrer" title={`Reported by ${SOURCE_INFO[w.source].name}`} className={`${btn} border-teal text-teal-ink`}><LockOpen className="h-3.5 w-3.5" aria-hidden="true" /> Free version</a>}
                    {hasMore && <button type="button" className={btn} aria-expanded={moreFor === w.id} onClick={() => setMoreFor((m) => (m === w.id ? null : w.id))}><MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> More</button>}
                    <span className={moreFor === w.id ? "contents" : "hidden"}>
                      {w.openalexId && <button type="button" className={btn} disabled={loading} onClick={() => startChase(w, "citing")}>Papers citing this{w.citedBy ? ` (${w.citedBy.toLocaleString("en-GB")})` : ""}</button>}
                      {w.openalexId && w.referencesCount !== 0 && <button type="button" className={btn} disabled={loading} onClick={() => startChase(w, "referencedBy")}>Its references{w.referencesCount ? ` (${w.referencesCount.toLocaleString("en-GB")})` : ""}</button>}
                      {canShowAbstract && <button type="button" className={btn} onClick={() => showAbstract(w)} disabled={abstracts[w.id] === "loading"}>{abstracts[w.id] === "loading" ? "Loading..." : "Show abstract"}</button>}
                      {w.doi && <FullText doi={w.doi} hasFreeCopy={!!(w.openAccess?.isOa && w.openAccess.url)} proxyPrefix={proxyPrefix} canSave={signedIn === true} studyId={studyId || null}
                        savedPdfId={libraryPdfs[normalizeDoi(w.doi) ?? ""] ?? null} onSaved={(id) => { const d = normalizeDoi(w.doi); if (d) setLibraryPdfs((m) => ({ ...m, [d]: id })); }} />}
                    </span>
                  </div>
                  {abstracts[w.id] === null && <p className="mt-2 text-xs text-navy/60">PubMed has no abstract for this record.</p>}
                  {abs && <details className="mt-2 text-sm"><summary className="cursor-pointer text-navy/75">Abstract (as supplied by {SOURCE_INFO[w.source].name}; copyright stays with the publisher)</summary><p className="mt-1 whitespace-pre-line text-navy/85">{abs}</p></details>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {!loading && result && result.works.length > 0 && (
        <div className="mt-4 flex items-center justify-between">
          <button type="button" className={btn} disabled={loading || result.page <= 1} onClick={() => { window.scrollTo({ top: 0 }); void run(result.page - 1, "replace"); }}><ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous</button>
          <span className="text-xs text-navy/60">Page {result.page}</span>
          <button type="button" className={btn} disabled={loading || result.page >= pages} onClick={() => { window.scrollTo({ top: 0 }); void run(result.page + 1, "replace"); }}>Next <ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      )}

      {(chosen.length > 0 || pdfRun) && (
        <section aria-label="Selected records" className="sticky bottom-3 z-10 mt-6 rounded-xl border border-cobalt bg-white p-3 shadow-lg">
          {panel === "export" && (
            <div className="mb-3 border-b border-line pb-3">
              <p className="text-xs font-medium text-navy/70">Download the selected records</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => download("references.ris", writeRis(refs()), "application/x-research-info-systems")}><Download className="h-3.5 w-3.5" aria-hidden="true" /> RIS</button>
                <button type="button" className={btn} onClick={() => download("references.bib", writeBibtex(refs()), "text/x-bibtex")}><Download className="h-3.5 w-3.5" aria-hidden="true" /> BibTeX</button>
                <button type="button" className={btn} onClick={() => download("references.xml", writeEndnoteXml(refs()), "application/xml")}><Download className="h-3.5 w-3.5" aria-hidden="true" /> EndNote XML</button>
                <button type="button" className={btn} onClick={() => download("references.csv", worksToCsv(chosen), "text/csv;charset=utf-8")}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
                <button type="button" className={`${btn.replace("inline-flex ", "")} hidden sm:inline-flex`} onClick={() => { addToEvidence(); setPanel(null); }}><Table2 className="h-3.5 w-3.5" aria-hidden="true" /> Quick evidence table</button>
              </div>
            </div>
          )}
          {panel === "save" && (
            <div className="mb-3 border-b border-line pb-3">
              {signedIn === false ? (
                <p className="text-xs text-navy/65"><button type="button" onClick={goLogIn} className="font-medium text-cobalt underline">Log in</button> to save these to a research project. Your selection is kept.</p>
              ) : signedIn && studies.length === 0 ? (
                <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void createAndPick(); }}>
                  <div className="min-w-0 flex-1 basis-48"><label htmlFor="lit-new-project" className="block text-xs font-medium text-navy/70">You have no projects yet. Name one to save these to</label>
                    <input id="lit-new-project" className={input} value={newTitle} maxLength={500} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Cataract surgery outcomes at a district hospital" /></div>
                  <button type="submit" disabled={creating || !newTitle.trim()} className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50 sm:w-auto"><FolderPlus className="h-4 w-4" aria-hidden="true" /> {creating ? "Creating..." : "Create project"}</button>
                </form>
              ) : signedIn === null ? (
                <p className="text-xs text-navy/65">Loading your projects...</p>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1 basis-48"><label htmlFor="lit-study-pick" className="block text-xs font-medium text-navy/70">Project</label>
                    <select id="lit-study-pick" className={input} value={studyId} onChange={(e) => pickStudy(e.target.value)}>{studies.map((st) => <option key={st.id} value={st.id}>{st.title}</option>)}</select></div>
                  {context.collections.length > 0 && (
                    <div className="min-w-0 flex-1 basis-48"><label htmlFor="lit-collection" className="block text-xs font-medium text-navy/70">Collection</label>
                      <select id="lit-collection" className={input} value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
                        <option value="">No collection</option>
                        {context.collections.map((c) => <option key={c.id} value={c.id}>{c.name}{context.reviewCollectionIds.includes(c.id) ? " (screened in the review)" : ""}</option>)}
                      </select></div>
                  )}
                  <label className="flex w-full items-center gap-2 text-xs text-navy/75"><input type="checkbox" checked={alsoEvidence} onChange={(e) => setAlsoEvidence(e.target.checked)} /> Also add to the project&apos;s evidence table</label>
                  <label className="flex w-full items-center gap-2 text-xs text-navy/75"><input type="checkbox" checked={alsoPdfs} onChange={(e) => setAlsoPdfs(e.target.checked)} /> Also save free PDFs to my library
                    <Hint label="About free PDFs" compact>Only papers with a free, legal copy are downloaded, one at a time. They are filed under this project and count toward your library&apos;s space on your plan. When the library is full, the rest are skipped and counted.</Hint></label>
                  <button type="button" disabled={saving} onClick={save} className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50 sm:w-auto"><FolderPlus className="h-4 w-4" aria-hidden="true" /> {saving ? "Saving..." : `Save ${chosen.length}`}</button>
                </div>
              )}
              {saveMsg && (
                <p role="status" className={`mt-2 text-sm ${saveMsg.ok ? "text-teal-ink" : "text-red-700"}`}>
                  {saveMsg.text}
                  {saveMsg.studyId && <> <Link href={`/studies/${saveMsg.studyId}/references`} className="text-cobalt underline">Open references</Link>{saveMsg.evidence && <> · <Link href={`/studies/${saveMsg.studyId}/evidence`} className="text-cobalt underline">Evidence table</Link></>}</>}
                </p>
              )}
            </div>
          )}
          {pdfRun && (
            <div role="status" className={`flex items-start gap-2 text-xs ${pdfRun.summary.limit || (!pdfRun.running && pdfRun.summary.failed) ? "text-red-700" : "text-teal-ink"} ${chosen.length ? "mb-3 border-b border-line pb-3" : ""}`}>
              <p className="mr-auto min-w-0">
                {pdfRun.running ? `Saving free PDFs in the background: ${pdfRun.done} of ${pdfRun.total}. You can keep working.` : pdfSummaryText(pdfRun.summary, pdfRun.stopped)}
                {pdfRun.summary.saved + pdfRun.summary.inLibrary > 0 && <> <Link href="/library" className="text-cobalt underline">PDF library</Link></>}
              </p>
              {pdfRun.running
                ? <button type="button" className="shrink-0 text-navy/70 underline hover:text-navy" onClick={() => pdfQueue.current?.stop()}>Stop</button>
                : <button type="button" aria-label="Close the PDF summary" className="shrink-0 rounded-md p-0.5 text-navy/60 hover:text-navy" onClick={() => setPdfRun(null)}><X className="h-3.5 w-3.5" aria-hidden="true" /></button>}
            </div>
          )}
          {chosen.length > 0 && <div className="flex items-center gap-2">
            <p className="mr-auto text-sm font-medium text-navy">{chosen.length} selected</p>
            <button type="button" aria-expanded={panel === "export"} className={btn} onClick={() => setPanel((x) => (x === "export" ? null : "export"))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Export</button>
            <button type="button" aria-expanded={signedIn === false ? undefined : panel === "save"} onClick={() => { if (signedIn === false) goLogIn(); else setPanel((x) => (x === "save" ? null : "save")); }} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark"><FolderPlus className="h-3.5 w-3.5" aria-hidden="true" /> Save</button>
            <button type="button" aria-label="Clear the selection" className="rounded-md p-1.5 text-navy/60 hover:text-navy" onClick={() => { setSelected(new Map()); setPanel(null); }}><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>}
        </section>
      )}

      {evidence.length > 0 && (
        <section aria-label="Evidence table" className="mt-8 hidden sm:block">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-navy"><BookOpenCheck className="h-5 w-5 text-cobalt" aria-hidden="true" /> Quick evidence table</h2>
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => download("evidence-table.csv", evidenceCsv(evidence), "text/csv;charset=utf-8")}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
              <button type="button" className={btn} onClick={() => download("evidence-table.doc", evidenceDoc(evidence, "Evidence table"), "application/msword")}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Word (.doc)</button>
              <button type="button" className={btn} onClick={() => setEvidence([])}>Clear table</button>
            </div>
          </div>
          <p className="mt-1 text-xs text-navy/60">This table is not saved: it is lost when you leave the page. To keep notes, save the papers to a project with &quot;Also add to the project&apos;s evidence table&quot; ticked.</p>
          <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-white">
            <table className="min-w-[1100px] w-full text-sm">
              <thead><tr className="bg-paper text-left text-xs text-navy/70"><th className="px-2 py-2">Study</th><th className="px-2 py-2">Journal and year</th>{EVIDENCE_COLUMNS.map((c) => <th key={c.id} className="px-2 py-2">{c.label}</th>)}<th className="px-2 py-2"><span className="sr-only">Remove</span></th></tr></thead>
              <tbody>
                {evidence.map((r, i) => (
                  <tr key={r.workId} className="border-t border-line align-top">
                    <td className="px-2 py-2 font-medium text-navy">{r.study}<span className="block text-xs font-normal text-navy/60">{r.title}</span></td>
                    <td className="px-2 py-2 text-navy/75">{r.journal} {r.year}</td>
                    {EVIDENCE_COLUMNS.map((c) => <td key={c.id} className="px-1 py-1"><textarea aria-label={`${c.label} for ${r.study}`} rows={3} className="w-44 rounded border border-navy/20 bg-white p-1 text-xs" value={r[c.id]} onChange={(e) => setCell(i, c.id, e.target.value)} /></td>)}
                    <td className="px-2 py-2"><button type="button" aria-label={`Remove ${r.study}`} className="text-navy/50 hover:text-red-700" onClick={() => setEvidence((rows) => rows.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );

  if (top) {
    const names = (source === "all" ? chosenDbs(form.dbs, defaults) : [source]).map((d) => SOURCE_INFO[d].name);
    return (
      <>
        <section aria-labelledby="page-title" className="bg-[linear-gradient(to_bottom,var(--color-soft),var(--color-canvas)_70%)]">
          <Container className={searched ? "pt-6" : "pb-4 pt-9 sm:pt-12"}>
            <div className="mx-auto max-w-3xl text-center">
              <h1 id="page-title" className={searched ? "type-page" : "type-hero"}>{top.title} <span className={searched ? "text-primary" : "text-primary sm:block"}>{top.accent}</span></h1>
              {!searched && <p className="type-lead mx-auto mt-5 max-w-2xl">{top.lead}</p>}
              {/* Also a plain form, so a search typed before the page's scripts have loaded still runs. */}
              <form action="/literature" method="get" onSubmit={submit} aria-label="Search" className={searched ? "mt-4" : "mt-8"}>
                <div className="rounded-[1.25rem] border border-line-strong bg-surface p-3 text-left shadow-raised transition focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15 sm:p-4">
                  {advanced ? (
                    <div>
                      <label htmlFor="lit-query" className="block text-xs font-medium text-navy/70">PubMed query</label>
                      {queryBox}
                    </div>
                  ) : (
                    <>
                      <label htmlFor="lit-keywords" className="sr-only">Keywords or a question</label>
                      <input id="lit-keywords" name="keywords" type="search" enterKeyHint="search" placeholder="Topic, keywords or question" value={form.keywords} onChange={(e) => set("keywords", e.target.value)} maxLength={MAX_KEYWORDS}
                        className="block w-full min-w-0 bg-transparent px-2 py-1.5 text-lg leading-snug text-ink outline-none placeholder:text-ink-muted sm:text-xl" />
                    </>
                  )}
                  <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 ${searched ? "mt-2" : "mt-4"}`}>
                    <p className="px-2 text-sm text-ink-muted">Searches {list(names)}</p>
                    <button type="submit" disabled={loading} aria-busy={loading} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-6 text-[15px] font-medium text-white transition hover:bg-primary-hover max-sm:w-full ${loading ? "" : "disabled:opacity-60"}`}>{searchIcon}{searchText}</button>
                  </div>
                </div>
                {!searched && (
                  <ul aria-label="Example searches" className="mt-4 flex flex-wrap justify-center gap-2.5">
                    {top.examples.map((q) => (
                      <li key={q} className="max-w-full">
                        <button type="button" onClick={() => searchExample(q)} className="min-h-11 rounded-full border border-line bg-surface px-4 py-2 text-sm leading-snug text-ink-soft shadow-card transition hover:border-primary/40 hover:text-primary">{q}</button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-center gap-x-6">
                  {filtersButton("inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary", "More filters")}
                  <div className="text-left has-[section]:w-full [&>button]:mt-0 [&>button]:min-h-11">{fromQuestion}</div>
                </div>
                <div id="lit-filters" className={filtersOpen ? "mt-2 rounded-xl border border-line bg-white p-4 text-left shadow-card" : "hidden"}>
                  {sourceTabs}
                  {blurb}
                  <div className="mt-3">{advancedToggle}{fields}</div>
                </div>
              </form>
            </div>
          </Container>
        </section>
        <Container className="pb-16">{results}</Container>
      </>
    );
  }

  return (
    <div>
      {auth.dialog}
      {fromStudy && studies.some((st) => st.id === fromStudy) && (
        <p className="mb-3 text-sm"><Link href={`/studies/${fromStudy}/references`} className="inline-flex items-center gap-1 text-cobalt underline"><ChevronLeft className="h-4 w-4" aria-hidden="true" />Back to {studies.find((st) => st.id === fromStudy)?.title}</Link></p>
      )}
      {sourceTabs}
      {blurb}
      {fromQuestion}

      <form onSubmit={submit} className="mt-4 rounded-xl border border-line bg-white p-4" aria-label="Search">
        {advancedToggle}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          {advanced ? (
            <div className="min-w-0 flex-1">
              <label htmlFor="lit-query" className="block text-xs font-medium text-navy/70">PubMed query</label>
              {queryBox}
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <label htmlFor="lit-keywords" className="block text-xs font-medium text-navy/70">Keywords or a question</label>
              <input id="lit-keywords" type="search" enterKeyHint="search" className={input} value={form.keywords} onChange={(e) => set("keywords", e.target.value)} maxLength={MAX_KEYWORDS} />
            </div>
          )}
          <button type="submit" disabled={loading} aria-busy={loading} className={`inline-flex items-center justify-center gap-2 rounded-md bg-cobalt px-5 py-2.5 text-sm font-medium text-white hover:bg-cobalt-dark sm:w-40 ${loading ? "" : "disabled:opacity-60"}`}>{searchIcon}{searchText}</button>
        </div>
        {filtersButton("mt-3 inline-flex items-center gap-1 text-sm font-medium text-cobalt sm:hidden", "Fields and filters")}
        <div id="lit-filters" className={filtersOpen ? "mt-3" : "mt-3 hidden sm:block"}>
          {fields}
        </div>
      </form>
      {results}
    </div>
  );
}
