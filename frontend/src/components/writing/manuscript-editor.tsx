"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  ArrowLeft, Bold, BookMarked, History, ImagePlus, Italic, List, ListOrdered, Maximize2, Minimize2, Minus, Printer, Redo2,
  Save, Sparkles, Strikethrough, Subscript, Superscript, Table2, TextQuote, Underline, Undo2, Link2, MessageSquarePlus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadStyle, type LoadedStyle } from "@/lib/csl/client";
import { StylePicker } from "@/components/citations/style-picker";
import type { CustomJournal } from "@/lib/writing/custom-journal";
import type { JournalReview } from "@/lib/writing/journal-review";
import { rowToRef, toCslItem, type CslItem, type RefRow } from "@/lib/refs/convert";
import { shortCitation } from "@/lib/literature/convert";
import { collectCitations, countWords, dropMissingCitations, outline, sectionWordCounts, safeHref, type CitationRef, type Doc, type DocNode } from "@/lib/writing/doc";
import { formatManuscript, type FormattedManuscript } from "@/lib/writing/format";
import { getTemplate, hintFor, type TemplateId } from "@/lib/writing/templates";
import { TENSE_NOTE, hasProtocolBlocks, reportsResults } from "@/lib/writing/protocol-template";
import { addReferenceForCitation, getLinkedTable, loadLatest, overwriteManuscript, saveManuscript, setManuscriptStyle } from "@/app/studies/[id]/writing/actions";
import { takeQueued, textParagraphs } from "@/lib/writing/send-to-writing";
import { linkedTableNode } from "@/lib/writing/linked-table";
import { DEFAULT_REPORT, formatCell } from "@/components/datastudio/result-view";
import { AiDraftCtx, buildExtensions, CitationCtx, insertCitationAt } from "./extensions";
import { fillResults } from "./results-fill";
import { countAiDrafts } from "@/lib/writing/results-fill";
import type { PickRef } from "./citation-dialog";
import { LinkedTableDialog, updateLinkedTables } from "./linked-table-dialog";
import { LinkedFigureDialog, updateLinkedFigures } from "./linked-figure";
import { ReviewInsertDialog, updateReviewItems } from "./review-insert";
import { placeAmendments, ResultsByObjectiveDialog } from "./results-by-objective";
import { isReportTemplate, writingListHref } from "@/lib/writing/templates";
import { ProtocolBlockDialog, updateProtocolBlocks } from "./protocol-block-dialog";
import type { CommentDraft } from "./comments-panel";
import type { AiTool } from "./ai-panel";
import { showQuote } from "./show-quote";
import { ghostKey, setGhost } from "./ghost-text";
import { suggestContinuation } from "@/app/studies/[id]/writing/ai-actions";
import { completionNodes, MAX_COMPLETE_BEFORE } from "@/lib/writing/ai";
import { anchorFor, buildTextIndex, charRange } from "@/lib/writing/anchors";
import { MIN_WORDS, citationCheck, citationIssueCount, uncitedParagraphs, type CheckRef } from "@/lib/writing/checks";
import { docxFile, downloadDocx, printAsPdf } from "./export";
import { SaveToCloud } from "@/components/cloud/save-to-cloud";
import { CloudCopies } from "@/components/cloud/cloud-copies";
import { linkCloudCopy } from "@/app/studies/[id]/writing/cloud-actions";
import { LayoutPanel, loadLayout, saveLayout } from "./layout-panel";
import { EVIDENCE_COLUMNS, notesSummary, type Cells, type Column } from "@/lib/evidence/model";
import { ChangesPanel } from "./changes-panel";
import { SKIP_TRACKING } from "./track-changes";
import { More } from "@/components/ds/more";
import { Hint } from "@/components/ds/hint";
import { ServiceIcon } from "@/components/service-icon";

// Panels that open on demand load their code when first shown, so the editor itself opens sooner on a slow connection.
const panelLoading = () => <p className="p-3 text-xs text-navy/60">Loading...</p>;
const AiPanel = dynamic(() => import("./ai-panel").then((m) => m.AiPanel), { loading: panelLoading });
const HistoryPanel = dynamic(() => import("./history-panel").then((m) => m.HistoryPanel), { loading: panelLoading });
const CommentsPanel = dynamic(() => import("./comments-panel").then((m) => m.CommentsPanel), { loading: panelLoading });
const JournalPanel = dynamic(() => import("./journal-panel").then((m) => m.JournalPanel), { loading: panelLoading });
const CitationDialog = dynamic(() => import("./citation-dialog").then((m) => m.CitationDialog));
const DraftResultsDialog = dynamic(() => import("./draft-results-dialog").then((m) => m.DraftResultsDialog));

type Manuscript = { id: string; studyId: string; studyTitle: string; title: string; template: TemplateId; styleId: string; targetJournal: string | null; customJournal?: CustomJournal | null; journalReview?: JournalReview | null; revision: number; content: Doc };
type SavedRef = RefRow & { id: string };
type Status = "saved" | "dirty" | "saving" | "error" | "conflict";

// ProseMirror's JSON can share objects with non-plain prototypes, which React refuses to send to a server action. A JSON round trip makes plain copies.
const plainJson = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const AUTOSAVE_MS = 1500;
const MAX_FIGURE_BYTES = 5 * 1024 * 1024;
const FIGURE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };

function useManuscriptStyle(initial: string, onChange: (id: string) => void) {
  const [styleId, setStyleIdState] = useState(initial);
  const [style, setStyle] = useState<LoadedStyle | null>(null);
  // Which style id finished loading, and its error. Busy and error are derived from it, so the effect never sets state synchronously.
  const [loaded, setLoaded] = useState<{ id: string; error: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    loadStyle(styleId)
      .then((s) => { if (live) { setStyle(s); setLoaded({ id: styleId, error: null }); } })
      .catch((e: Error) => { if (live) setLoaded({ id: styleId, error: e.message }); });
    return () => { live = false; };
  }, [styleId]);
  const busy = loaded?.id !== styleId;
  const error = loaded?.id === styleId ? loaded.error : null;
  const setStyleId = (id: string) => { setStyleIdState(id); onChange(id); };
  return { styleId, setStyleId, style, busy, error };
}

function Btn({ label, onClick, active, disabled, children }: { label: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded text-navy hover:bg-soft disabled:opacity-40 ${active ? "bg-soft text-cobalt" : ""}`}>
      {children}
    </button>
  );
}
const Sep = () => <span aria-hidden="true" className="mx-1 h-5 w-px bg-line" />;

/** A PDF linked to a reference (the user's own, or shared with the project team), with the passages its owner highlighted. */
export type RefPdf = { id: string; title: string; highlights: { page: number; quote: string; note: string | null }[] };

export function ManuscriptEditor({ manuscript, references: initialReferences, notes = {}, noteColumns = [...EVIDENCE_COLUMNS], pdfs = {}, readOnly, canComment = false, initialThread = null, userId, myOrcid = null, myName = "Someone", review = false }: {
  manuscript: Manuscript; references: SavedRef[]; notes?: Record<string, Cells>; noteColumns?: Column[]; pdfs?: Record<string, RefPdf[]>; readOnly: boolean; canComment?: boolean; initialThread?: string | null; userId: string; myOrcid?: string | null;
  /** Shown beside this person's suggested edits. */
  myName?: string;
  /** The project screens records (a review): offer its report tables and figures. */
  review?: boolean;
}) {
  const { id, studyId } = manuscript;
  // Once the editor is open and the connection is idle, fetch the on-demand panels in the background so opening one is instant.
  useEffect(() => {
    const warm = () => { void import("./ai-panel"); void import("./comments-panel"); void import("./citation-dialog"); void import("./journal-panel"); void import("./history-panel"); };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (h: number) => void };
    if (w.requestIdleCallback) { const h = w.requestIdleCallback(warm); return () => w.cancelIdleCallback?.(h); }
    const t = setTimeout(warm, 3000);
    return () => clearTimeout(t);
  }, []);
  // References can grow while writing (added by DOI or PubMed ID from the citation dialog).
  const [references, setReferences] = useState(initialReferences);
  const openCite = useRef<(at?: number) => void>(() => {});
  const suggestRef = useRef<() => void>(() => {});
  const suggestSeq = useRef(0);
  const [title, setTitle] = useState(manuscript.title);
  const [status, setStatus] = useState<Status>("saved");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [words, setWords] = useState(() => countWords(manuscript.content));
  const [docSnap, setDocSnap] = useState<Doc>(manuscript.content);
  const [tab, setTab] = useState<"outline" | "refs" | "comments" | "style" | "ai">(initialThread ? "comments" : "outline");
  const [aiTool, setAiTool] = useState<AiTool>(readOnly ? "review" : "rewrite");
  const [commentDraft, setCommentDraft] = useState<CommentDraft | null>(null);
  const [activeThread, setActiveThread] = useState<string | null>(initialThread);
  const [docTick, setDocTick] = useState(0);
  const selectThread = useRef<(id: string) => void>(() => {});
  const [focus, setFocus] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [citeDialog, setCiteDialog] = useState<{ pos: number | null; items: CitationRef[]; at?: number } | null>(null);
  const [tableDialog, setTableDialog] = useState(false);
  const [figureDialog, setFigureDialog] = useState(false);
  const [reviewDialog, setReviewDialog] = useState(false);
  const [resultsDialog, setResultsDialog] = useState(false);
  const [draftDialog, setDraftDialog] = useState(false);
  const [fixing, setFixing] = useState<number | null>(null);
  const [filling, setFilling] = useState(false);
  const [protocolDialog, setProtocolDialog] = useState(false);
  const [exporting, setExporting] = useState<null | "docx" | "pdf">(null);
  const [cloudKey, setCloudKey] = useState(0);
  const [layout, setLayout] = useState(() => loadLayout(manuscript.id));
  const [showLayout, setShowLayout] = useState(false);
  const [saveLabel, setSaveLabel] = useState("");
  const [labelOpen, setLabelOpen] = useState(false);

  const revision = useRef(manuscript.revision);
  const titleRef = useRef(title);
  const dirty = useRef(false);
  const inflight = useRef<Promise<boolean> | null>(null);
  const conflict = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const styleState = useManuscriptStyle(manuscript.styleId, (sid) => { if (!readOnly) setManuscriptStyle(id, sid); });

  const items: CslItem[] = useMemo(() => references.map((r) => toCslItem(rowToRef(r), r.id)), [references]);
  const pickRefs: PickRef[] = useMemo(() => references.map((r) => {
    const ref = rowToRef(r);
    return { id: r.id, title: ref.title, authorsText: ref.authors.map((a) => a.literal ?? a.family).filter(Boolean).slice(0, 3).join(", ") + (ref.authors.length > 3 ? " et al." : ""), year: ref.year ?? null, notes: notesSummary(notes[r.id]) || undefined };
  }), [references, notes]);
  const fallback = useMemo(() => Object.fromEntries(references.map((r) => { const ref = rowToRef(r); return [r.id, shortCitation(ref.authors, ref.year)]; })), [references]);

  // ---- Saving ----
  const doSave = useCallback(async (snapshot?: string): Promise<boolean> => {
    if (readOnly || conflict.current) return false;
    if (inflight.current) { await inflight.current; if (!dirty.current && !snapshot) return true; }
    const editor = editorRef.current;
    if (!editor) return false;
    if (!dirty.current && !snapshot) return true;
    const run = (async () => {
      setStatus("saving"); dirty.current = false;
      const r = await saveManuscript(studyId, id, revision.current, titleRef.current, plainJson(editor.getJSON()), snapshot ? { snapshot: true, label: snapshot } : {});
      if (r.ok) {
        revision.current = r.revision; setSavedAt(new Date()); setMessage(null);
        setStatus(dirty.current ? "dirty" : "saved");
        if (dirty.current) schedule();
        return true;
      }
      if (r.conflict) { conflict.current = true; dirty.current = true; setStatus("conflict"); setMessage(r.error); return false; }
      dirty.current = true; setStatus("error"); setMessage(r.error);
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => { void doSave(); }, 10_000);
      return false;
    })();
    inflight.current = run;
    const ok = await run;
    if (inflight.current === run) inflight.current = null;
    return ok;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, studyId, readOnly]);

  function schedule() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void doSave(); }, AUTOSAVE_MS);
  }
  const markDirty = useCallback(() => {
    if (readOnly) return;
    dirty.current = true;
    if (!conflict.current) setStatus((s) => (s === "saving" ? s : "dirty"));
    schedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  // ---- Editor ----
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const editor = useEditor({
    extensions: useMemo(() => buildExtensions("Start writing. Use the toolbar for headings, tables, figures and citations.", { onSelectThread: (id) => selectThread.current(id), onCite: (at) => openCite.current(at), onSuggest: () => suggestRef.current() }), []),
    content: manuscript.content,
    editable: !readOnly,
    immediatelyRender: false,
    editorProps: { attributes: { class: "manuscript-body focus:outline-none", role: "textbox", "aria-multiline": "true", "aria-label": "Manuscript text", spellcheck: "true" } },
    onUpdate: ({ editor: ed }) => {
      markDirty();
      if (snapTimer.current) clearTimeout(snapTimer.current);
      snapTimer.current = setTimeout(() => { const json = ed.getJSON() as Doc; setDocSnap(json); setWords(countWords(json)); setDocTick((n) => n + 1); }, 400);
    },
  });
  useEffect(() => { editorRef.current = editor; }, [editor]);

  // ---- Suggest edits (track changes): on or off for this manuscript, remembered in this browser ----
  const suggestKey = `toprot:suggest:${id}`;
  const suggesting = useSyncExternalStore(
    (onChange) => { window.addEventListener("storage", onChange); window.addEventListener("toprot-suggest", onChange); return () => { window.removeEventListener("storage", onChange); window.removeEventListener("toprot-suggest", onChange); }; },
    () => { try { return localStorage.getItem(suggestKey) === "1"; } catch { return false; } },
    () => false,
  );
  useEffect(() => {
    if (!editor) return;
    editor.storage.trackChanges.enabled = suggesting && !readOnly;
    editor.storage.trackChanges.author = { id: userId, name: myName };
  }, [editor, suggesting, readOnly, userId, myName]);
  const toggleSuggesting = () => { try { localStorage.setItem(suggestKey, suggesting ? "0" : "1"); } catch { /* storage unavailable */ } window.dispatchEvent(new Event("toprot-suggest")); };

  // Results sent from Data Studio ("Send to Writing"): added once at the end, after a version is saved, so History can undo it.
  const placedQueued = useRef(false);
  useEffect(() => {
    if (!editor || readOnly || placedQueued.current) return;
    placedQueued.current = true;
    const q = takeQueued(id);
    if (!q) return;
    void (async () => {
      await doSave("Before adding Data Studio results");
      const fmt = (v: string | number | null, kind: string | undefined) => formatCell(v, kind, DEFAULT_REPORT);
      const nodes: DocNode[] = textParagraphs(q.text).map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] }));
      let tables = 0;
      for (const a of q.analyses) {
        for (let k = 0; k < a.tables; k++) {
          const r = await getLinkedTable(studyId, a.id, k);
          if (!r.table) continue;
          nodes.push({ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: r.table.title }] }, linkedTableNode(r.table, { analysisId: r.table.analysisId ?? a.id, tableIndex: r.table.tableIndex ?? k }, fmt));
          tables++;
        }
      }
      if (!nodes.length) return;
      editor.chain().insertContentAt(editor.state.doc.content.size, nodes).scrollIntoView().run();
      setMessage(`Added the Data Studio text${tables ? ` and ${tables} linked table${tables === 1 ? "" : "s"}` : ""} at the end. A version was saved first, in History.`);
    })();
  }, [editor, readOnly, id, studyId, doSave]);

  // A dissertation or report fills in its own results: on opening, results linked to an objective in Data Studio are placed in the
  // Results chapter and those already placed are brought up to date (components/writing/results-fill.ts). Edits made here are kept.
  const filledOnOpen = useRef(false);
  useEffect(() => {
    if (!editor || readOnly || filledOnOpen.current || !isReportTemplate(manuscript.template)) return;
    filledOnOpen.current = true;
    void fillResults(studyId, editor, userId, id).then((r) => { if (r.text && !editor.isDestroyed) setMessage(r.text); }).catch(() => undefined);
  }, [editor, readOnly, studyId, userId, id, manuscript.template]);
  const updateResults = async () => {
    if (!editor || filling) return;
    setFilling(true); setMessage("Updating results from Data Studio...");
    try { const r = await fillResults(studyId, editor, userId, id); setMessage(r.text || (r.hasResults ? "Results are up to date with Data Studio." : "No saved results are linked to an objective yet. In Data Studio, choose which objective each result answers.")); }
    catch { setMessage("The results could not be updated. Try again."); }
    finally { setFilling(false); }
  };
  const draftCtx = useMemo(() => ({
    fixing,
    onFixNumbers: readOnly ? undefined : (pos: number) => {
      if (!editor) return;
      setFixing(pos);
      void import("./draft-results-dialog").then((m) => m.fixDraftNumbers(studyId, editor, pos)).then(setMessage).catch(() => setMessage("The numbers could not be fixed. Try again.")).finally(() => setFixing(null));
    },
  }), [fixing, readOnly, editor, studyId]);

  const tb = useEditorState({
    editor,
    selector: ({ editor: e }) => !e ? null : {
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
      sup: e.isActive("superscript"), sub: e.isActive("subscript"), bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"), table: e.isActive("table"), link: e.isActive("link"),
      heading: [1, 2, 3, 4].find((l) => e.isActive("heading", { level: l })) ?? 0,
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    },
  });

  // Titles, and flushing before the page goes away.
  useEffect(() => { titleRef.current = title; }, [title]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && dirty.current) void doSave(); };
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current && !readOnly) { e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("beforeunload", onUnload); };
  }, [doSave, readOnly]);
  useEffect(() => () => { [timer, snapTimer, retryTimer].forEach((t) => t.current && clearTimeout(t.current)); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void doSave(); }
      if (e.key === "Escape" && focus && !citeDialog) setFocus(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doSave, focus, citeDialog]);

  // ---- Formatting (citations and bibliography) ----
  const { formatted, formatError } = useMemo((): { formatted: FormattedManuscript | null; formatError: string | null } => {
    if (!styleState.style) return { formatted: null, formatError: null };
    try { return { formatted: formatManuscript(docSnap, items, styleState.style), formatError: null }; }
    catch { return { formatted: null, formatError: "This citation style could not format your references. Try another style." }; }
  }, [docSnap, items, styleState.style]);

  const ctx = useMemo(() => ({
    labels: formatted?.labels ?? [], kind: formatted?.kind ?? "in-text", fallback,
    onEdit: (pos: number) => {
      if (readOnly || !editor) return;
      const node = editor.state.doc.nodeAt(pos);
      setCiteDialog({ pos, items: (node?.attrs.items as CitationRef[]) ?? [] });
    },
  }), [formatted, fallback, readOnly, editor]);

  // ---- Actions ----
  const insertCitation = (picked: CitationRef[]) => {
    if (!editor || !citeDialog) return;
    if (citeDialog.pos === null) insertCitationAt(editor, picked, citeDialog.at);
    else editor.chain().focus().setNodeSelection(citeDialog.pos).updateAttributes("citation", { items: picked }).run();
    setCiteDialog(null);
  };
  const citeNow = (refId: string) => {
    if (!editor || readOnly) return;
    editor.chain().focus().insertContent({ type: "citation", attrs: { items: [{ id: refId }] } }).run();
  };
  useEffect(() => { selectThread.current = (tid: string) => { setActiveThread(tid); setTab("comments"); }; }, []);
  useEffect(() => { openCite.current = (at) => { if (!readOnly) setCiteDialog({ pos: null, items: [], at }); }; }, [readOnly]);
  // Ctrl+Space: a next-sentence suggestion from the project's saved articles, shown in grey at the cursor (Tab accepts, Esc dismisses).
  useEffect(() => {
    suggestRef.current = () => {
      if (!editor || readOnly) return;
      const { state } = editor;
      const { empty, from, $from } = state.selection;
      if (!empty || $from.parent.type.name !== "paragraph") { setMessage("Put the cursor where you are writing in a paragraph, then ask for a suggestion."); return; }
      let section = "";
      state.doc.nodesBetween(0, from, (n, pos) => { if (n.type.name === "heading" && pos < from) section = n.textContent; return !n.isTextblock; });
      const before = state.doc.textBetween(Math.max(0, from - MAX_COMPLETE_BEFORE), from, "\n", "");
      const seq = ++suggestSeq.current;
      const doc = state.doc;
      setMessage(null);
      setGhost(editor.view, { pos: from, loading: true });
      const settle = (note: string | null) => { setGhost(editor.view, null); if (note) setMessage(note); };
      suggestContinuation(studyId, id, section, before, crypto.randomUUID()).then((r) => {
        if (seq !== suggestSeq.current || editor.isDestroyed) return;
        const g = ghostKey.getState(editor.state);
        // Typing or moving the cursor while waiting cancels the suggestion.
        if (!g?.loading || g.pos !== from || editor.state.doc !== doc) return;
        if ("error" in r) return settle(r.error);
        const s = r.value.suggestion;
        if (!s) return settle(r.value.reason ?? "No suggestion this time.");
        const nodes = completionNodes(s, before);
        const lead = nodes[0]?.text?.startsWith(" ") ? " " : "";
        setGhost(editor.view, { pos: from, loading: false, text: lead + s.text, cites: s.refIds.length, nodes });
        // On a phone the AI panel sits below the text: bring the suggestion into view so Accept and Dismiss can be tapped.
        editor.commands.scrollIntoView();
        const used = r.credits > 0 ? ` Used ${r.credits.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credit${r.credits === 1 ? "" : "s"}.` : "";
        setMessage(`Suggestion based on ${s.sourceLabels.slice(0, 2).join("; ")}${s.sourceLabels.length > 2 ? " and more" : ""}. Accept or Dismiss it next to the text (Tab or Esc on a keyboard).${used}`);
      }).catch(() => { if (seq === suggestSeq.current && !editor.isDestroyed) settle("The suggestion request failed. Try again."); });
    };
  }, [editor, readOnly, studyId, id]);
  const addReferenceHere = async (identifier: string): Promise<{ id?: string; error?: string; existed?: boolean }> => {
    const r = await addReferenceForCitation(studyId, identifier);
    if (!r.row) return { error: r.error ?? "Could not add that reference." };
    const row = r.row;
    setReferences((all) => (all.some((x) => x.id === row.id) ? all : [...all, row]));
    return { id: row.id, existed: r.existed };
  };
  // The passage to comment on: the editor's selection, or the browser's when the editor is read-only and did not take it.
  const startComment = (whole = false) => {
    if (!editor) return;
    if (whole) { setCommentDraft({ anchor: null }); setTab("comments"); setFocus(false); return; }
    let { from, to } = editor.state.selection;
    if (from === to) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed && editor.view.dom.contains(sel.anchorNode) && editor.view.dom.contains(sel.focusNode)) {
        try {
          const a = editor.view.posAtDOM(sel.anchorNode!, sel.anchorOffset), b = editor.view.posAtDOM(sel.focusNode!, sel.focusOffset);
          from = Math.min(a, b); to = Math.max(a, b);
        } catch { /* outside the text */ }
      }
    }
    const index = buildTextIndex(editor.state.doc as never);
    const chars = from < to ? charRange(index, from, to) : null;
    const anchor = chars ? anchorFor(index, chars[0], chars[1]) : null;
    if (!anchor) { setMessage("Select the words you want to comment on first, then choose Comment."); return; }
    if (index.text.slice(chars![0], chars![1]).length > 1000) { setMessage("Select a shorter passage (up to 1,000 characters) to comment on."); return; }
    setMessage(null); setCommentDraft({ anchor }); setTab("comments"); setFocus(false);
  };
  const removeCitation = () => {
    if (!editor || citeDialog?.pos == null) return;
    editor.chain().focus().setNodeSelection(citeDialog.pos).deleteSelection().run();
    setCiteDialog(null);
  };
  const dropMissing = () => {
    if (!editor) return;
    const r = dropMissingCitations(editor.getJSON() as Doc, new Set(references.map((x) => x.id)));
    // Not a suggested edit: in Suggest edits mode a tracked setContent would mark the whole manuscript as deleted and reinserted.
    editor.chain().setMeta(SKIP_TRACKING, true).setContent(r.doc, { emitUpdate: true }).run();
    setMessage(`Removed ${r.removed} citation${r.removed === 1 ? "" : "s"} to references that are no longer in this study.`);
  };
  const setLink = () => {
    if (!editor) return;
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Link address (https://...). Leave empty to remove the link.", prev ?? "https://");
    if (url === null) return;
    if (url.trim() === "") { editor.chain().focus().extendMarkRange("link").unsetLink().run(); return; }
    const safe = safeHref(url);
    if (!safe) { setMessage("Only web (https://) and email (mailto:) links are allowed."); return; }
    editor.chain().focus().extendMarkRange("link").setLink({ href: safe }).run();
  };

  const uploadFigure = async (file: File) => {
    if (!editor) return;
    setMessage(null);
    const ext = FIGURE_TYPES[file.type];
    if (!ext) { setMessage("Figures must be PNG, JPEG or GIF images."); return; }
    if (file.size > MAX_FIGURE_BYTES) { setMessage("That image is over 5 MB. Compress it and try again."); return; }
    const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
      img.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
      img.src = url;
    });
    if (!dims) { setMessage("That file could not be read as an image."); return; }
    const path = `${userId}/${id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from("manuscript-figures").upload(path, file, { contentType: file.type, upsert: false });
    if (error) { setMessage(/security|policy|exceed|size/i.test(error.message) ? "Could not upload: you may have reached the 50 MB figure limit." : "Could not upload the image. Try again."); return; }
    editor.chain().focus().insertContent({ type: "figure", attrs: { path, alt: "", caption: "", width: dims.w, height: dims.h } }).run();
  };

  const needStyle = (): boolean => {
    const hasCitations = (editor?.getJSON() as Doc | undefined) && formatted === null && (docSnap.content.length > 0);
    if (hasCitations && (styleState.busy || styleState.error)) { setMessage("Wait for the citation style to load, or choose another style, before exporting."); return true; }
    return false;
  };
  const currentFormatted = (): FormattedManuscript | null => {
    if (!editor || !styleState.style) return null;
    return formatManuscript(editor.getJSON() as Doc, items, styleState.style);
  };
  // On a phone the side panel sits below the manuscript: this opens its AI tab and scrolls down to it. The cursor stays where it was
  // in the text, and the AI tools scroll back to it when they change the text.
  const panelRef = useRef<HTMLElement>(null);
  const [pendingPanel, setPendingPanel] = useState(false);
  const openAiTools = () => { setFocus(false); setTab("ai"); setPendingPanel(true); };
  useEffect(() => {
    if (!pendingPanel || !panelRef.current) return;
    panelRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    setPendingPanel(false);
  }, [pendingPanel, focus, tab]);
  const checkRefs: CheckRef[] = useMemo(() => references.map((r) => ({ id: r.id, title: r.title, hasAbstract: !!r.abstract?.trim(), hasPdf: (pdfs[r.id] ?? []).length > 0 })), [references, pdfs]);
  const exportDoc = async (kind: "docx" | "pdf") => {
    if (!editor || needStyle()) return;
    setExporting(kind); setMessage(null);
    try {
      if (!readOnly) await doSave();
      const json = editor.getJSON() as Doc;
      const fmt = currentFormatted();
      if (kind === "docx") await downloadDocx(json, fmt, title, layout);
      else { const r = await printAsPdf(json, fmt, title, manuscript.studyTitle, layout); if (r.error) { setMessage(r.error); return; } }
      // A reminder, not a block: what is worth checking before the file is submitted.
      const c = citationCheck(json, checkRefs);
      const drafts = countAiDrafts(json);
      if (citationIssueCount(c) || drafts) {
        const parts = [
          drafts && `${drafts} AI draft${drafts === 1 ? "" : "s"} not accepted yet`,
          c.statistics.length && `${c.statistics.length} figure${c.statistics.length === 1 ? "" : "s"} with no citation`,
          c.missing.length && `${c.missing.length} citation${c.missing.length === 1 ? "" : "s"} to a reference no longer in the project`,
          c.unverifiable.length && `${c.unverifiable.length} cited reference${c.unverifiable.length === 1 ? "" : "s"} with no abstract or PDF`,
        ].filter(Boolean);
        setMessage(`Exported. Before you submit, check: ${parts.join("; ")}.${citationIssueCount(c) ? " See AI, then Check citations." : ""}`);
      }
    } catch { setMessage("The export failed. Try again, or use the other export format."); }
    finally { setExporting(null); }
  };

  const makeDocx = async () => {
    if (!editor || needStyle()) return null;
    if (!readOnly) await doSave();
    return docxFile(editor.getJSON() as Doc, currentFormatted(), title, layout);
  };
  const resolveLoad = async () => {
    const r = await loadLatest(id);
    if ("error" in r) { setMessage(r.error); return; }
    editor?.commands.setContent(r.content, { emitUpdate: false });
    revision.current = r.revision; setTitle(r.title); titleRef.current = r.title;
    conflict.current = false; dirty.current = false; setStatus("saved"); setMessage(null);
    const j = r.content as Doc; setDocSnap(j); setWords(countWords(j));
  };
  const resolveOverwrite = async () => {
    if (!editor) return;
    setStatus("saving");
    const r = await overwriteManuscript(studyId, id, titleRef.current, plainJson(editor.getJSON()));
    if (r.ok) { revision.current = r.revision; conflict.current = false; dirty.current = false; setStatus("saved"); setSavedAt(new Date()); setMessage("Saved. The other copy was kept in the version history."); }
    else { setStatus("conflict"); setMessage(r.error); }
  };
  const restored = ({ revision: rev, title: t, content }: { revision: number; title: string; content: Doc }) => {
    editor?.commands.setContent(content, { emitUpdate: false });
    revision.current = rev; setTitle(t); titleRef.current = t; dirty.current = false; setStatus("saved"); setSavedAt(new Date());
    setDocSnap(content); setWords(countWords(content));
    setMessage("Version restored. Your previous text is in the history as a restore point.");
  };
  const saveVersion = async () => {
    dirty.current = true;
    const ok = await doSave(saveLabel.trim() || "Saved version");
    if (ok) { setSaveLabel(""); setLabelOpen(false); setMessage("Version saved."); }
  };

  // Top-level headings only, the same ones outline() lists, so the outline's index finds its own heading.
  const headingPositions = () => { const out: number[] = []; editor?.state.doc.forEach((n, pos) => { if (n.type.name === "heading") out.push(pos); }); return out; };
  const goToHeading = (i: number) => { const p = headingPositions()[i]; if (p !== undefined && editor) editor.chain().focus().setTextSelection(p + 1).scrollIntoView().run(); };

  const heads = useMemo(() => outline(docSnap), [docSnap]);
  const uncited = useMemo(() => uncitedParagraphs(docSnap), [docSnap]);
  const goToBlock = (i: number) => {
    if (!editor) return;
    let pos = 0;
    for (let k = 0; k < i && k < editor.state.doc.childCount; k++) pos += editor.state.doc.child(k).nodeSize;
    editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
  };
  const sections = useMemo(() => sectionWordCounts(docSnap), [docSnap]);
  const citedCount = useMemo(() => {
    const known = new Set(references.map((r) => r.id));
    return new Set(collectCitations(docSnap).flat().map((c) => c.id).filter((rid) => known.has(rid))).size;
  }, [docSnap, references]);
  const tpl = getTemplate(manuscript.template);

  const statusText = status === "saving" ? "Saving..." : status === "dirty" ? "Unsaved changes" : status === "error" ? "Could not save. Retrying" : status === "conflict" ? "Not saved: changed elsewhere" : savedAt ? `Saved ${savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "All changes saved";
  const statusColor = status === "error" || status === "conflict" ? "text-red-700" : "text-navy/65";

  return (
    <div className="mx-auto w-full max-w-[1400px] px-3 pb-16 pt-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={writingListHref(studyId, manuscript.template)} className="inline-flex items-center gap-1 text-sm text-navy/70 hover:text-cobalt"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Manuscripts</Link>
        <span className="text-navy/30" aria-hidden="true">/</span>
        <label htmlFor="ms-title" className="sr-only">Manuscript title</label>
        <input id="ms-title" value={title} maxLength={200} readOnly={readOnly} onChange={(e) => { setTitle(e.target.value); titleRef.current = e.target.value; markDirty(); }}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-2 py-1 text-base font-semibold text-navy hover:border-line focus:border-cobalt focus:outline-none" />
        <span role="status" aria-live="polite" className={`text-xs ${statusColor}`}>{readOnly ? "Read only" : statusText}</span>
        <span className="text-xs text-navy/65" title="Words in the text, tables and figure captions. Citations and the reference list are not counted.">{words.toLocaleString()} words{tpl.wordTarget ? ` of about ${tpl.wordTarget}` : ""}</span>
      </div>

      {conflict.current && status === "conflict" && (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-medium">A newer copy of this manuscript was saved from another tab or device.</p>
          <p className="mt-1">Autosave is paused so nothing is overwritten.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={resolveLoad} className="rounded-md border border-navy/30 bg-white px-3 py-1.5 text-sm text-navy hover:border-cobalt">Load the newer copy (discard changes in this tab)</button>
            <button type="button" onClick={resolveOverwrite} className="rounded-md bg-cobalt px-3 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark">Keep this tab&apos;s text (the other copy goes to history)</button>
          </div>
        </div>
      )}
      {message && status !== "conflict" && <p role="status" className="mt-2 rounded-md bg-soft px-3 py-2 text-sm text-navy">{message}</p>}
      {suggesting && !readOnly && <p className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Suggesting: your edits show as changes that can be accepted or rejected, in Comments.</p>}
      {readOnly && <p className="mt-2 rounded-md bg-soft px-3 py-2 text-sm text-navy">You can read this manuscript but not edit it.{canComment ? " Select any words and choose Comment to leave a comment on that passage." : ""}</p>}
      {formatted && formatted.missing.length > 0 && !readOnly && (
        <p role="alert" className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {formatted.missing.length} cited reference{formatted.missing.length === 1 ? " is" : "s are"} no longer in this study&apos;s library. <button type="button" onClick={dropMissing} className="underline">Remove those citations</button>
        </p>
      )}

      {!readOnly && !focus && (
        <div role="toolbar" aria-label="Formatting" className="sticky top-0 z-10 mt-3 flex flex-wrap items-center gap-0.5 rounded-md border border-line bg-white px-2 py-1">
          <Btn label="Undo" onClick={() => editor?.chain().focus().undo().run()} disabled={!tb?.canUndo}><Undo2 className="h-4 w-4" /></Btn>
          <Btn label="Redo" onClick={() => editor?.chain().focus().redo().run()} disabled={!tb?.canRedo}><Redo2 className="h-4 w-4" /></Btn>
          <Sep />
          <button type="button" aria-pressed={suggesting} onClick={toggleSuggesting} title="Show your edits as suggestions others can accept or reject"
            className={`h-8 whitespace-nowrap rounded px-2 text-xs font-medium ${suggesting ? "bg-emerald-700 text-white" : "text-navy hover:bg-soft"}`}>Suggest edits</button>
          <Sep />
          <label htmlFor="ms-block" className="sr-only">Text style</label>
          <select id="ms-block" value={tb?.heading ?? 0} onChange={(e) => { const l = Number(e.target.value); const c = editor?.chain().focus(); if (!c) return; if (l === 0) c.setParagraph().run(); else c.setHeading({ level: l as 1 | 2 | 3 | 4 }).run(); }} className="h-8 rounded border border-navy/25 bg-white px-2 text-sm text-navy">
            <option value={0}>Paragraph</option><option value={1}>Heading 1</option><option value={2}>Heading 2</option><option value={3}>Heading 3</option><option value={4}>Heading 4</option>
          </select>
          <Sep />
          <Btn label="Bold" active={tb?.bold} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold className="h-4 w-4" /></Btn>
          <Btn label="Italic" active={tb?.italic} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic className="h-4 w-4" /></Btn>
          <Btn label="Underline" active={tb?.underline} onClick={() => editor?.chain().focus().toggleUnderline().run()}><Underline className="h-4 w-4" /></Btn>
          <Btn label="Strikethrough" active={tb?.strike} onClick={() => editor?.chain().focus().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></Btn>
          <Btn label="Superscript" active={tb?.sup} onClick={() => editor?.chain().focus().toggleSuperscript().run()}><Superscript className="h-4 w-4" /></Btn>
          <Btn label="Subscript" active={tb?.sub} onClick={() => editor?.chain().focus().toggleSubscript().run()}><Subscript className="h-4 w-4" /></Btn>
          <Btn label="Link" active={tb?.link} onClick={setLink}><Link2 className="h-4 w-4" /></Btn>
          <Sep />
          <Btn label="Bulleted list" active={tb?.bullet} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List className="h-4 w-4" /></Btn>
          <Btn label="Numbered list" active={tb?.ordered} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></Btn>
          <Btn label="Block quote" active={tb?.quote} onClick={() => editor?.chain().focus().toggleBlockquote().run()}><TextQuote className="h-4 w-4" /></Btn>
          <Btn label="Horizontal line" onClick={() => editor?.chain().focus().setHorizontalRule().run()}><Minus className="h-4 w-4" /></Btn>
          <Sep />
          <Btn label="Insert table" onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 className="h-4 w-4" /></Btn>
          <Btn label="Insert figure" onClick={() => fileInput.current?.click()}><ImagePlus className="h-4 w-4" /></Btn>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadFigure(f); }} />
          <Btn label="Insert citation (type @ or press Ctrl+Shift+C)" onClick={() => setCiteDialog({ pos: null, items: [] })}><BookMarked className="h-4 w-4" /></Btn>
          <Sep />
          <More keepFocus closeOnPick label="Insert" buttonClassName="inline-flex items-center gap-0.5 rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt" className="py-1">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setProtocolDialog(true)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Insert from protocol</button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setTableDialog(true)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Data Studio table</button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setFigureDialog(true)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Data Studio chart</button>
            {review && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setReviewDialog(true)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">From the review</button>}
            {isReportTemplate(manuscript.template) && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setResultsDialog(true)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Results by objective</button>}
            {isReportTemplate(manuscript.template) && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setDraftDialog(true)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Draft results text</button>}
            {isReportTemplate(manuscript.template) && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={async () => { if (editor) setMessage(await placeAmendments(studyId, editor)); }} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Amendments and deviations</button>}
          </More>
          <More keepFocus closeOnPick label="Update" buttonClassName="ml-0.5 inline-flex items-center gap-0.5 rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt" className="py-1">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={async () => {
              if (editor) setMessage(await updateProtocolBlocks(studyId, editor, (n) => window.confirm(`${n} protocol block${n === 1 ? " has" : "s have"} been edited in this manuscript. Replace ${n === 1 ? "it" : "them"} with the current protocol text too? Choose Cancel to keep your edits.`), { userId, manuscriptId: id }));
            }} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Update from protocol</button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={async () => {
              if (!editor) return;
              setMessage("Updating linked tables and figures...");
              const tables = await updateLinkedTables(studyId, editor);
              const figures = await updateLinkedFigures(studyId, editor, userId, id);
              const fromReview = await updateReviewItems(studyId, editor, userId, id);
              const base = figures.found ? `${tables.startsWith("This manuscript has no") ? "" : `${tables} `}Figures: ${figures.text}` : tables;
              setMessage(fromReview.found ? `${base.startsWith("This manuscript has no") && !figures.found ? "" : `${base} `}From the review: ${fromReview.text}` : base);
            }} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt">Update linked tables and figures</button>
            {isReportTemplate(manuscript.template) && <button type="button" disabled={filling} onMouseDown={(e) => e.preventDefault()} onClick={() => void updateResults()} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50">Results from Data Studio</button>}
          </More>
          {tb?.table && (
            <span className="ml-1 flex flex-wrap items-center gap-1 border-l border-line pl-2 text-xs" role="group" aria-label="Table">
              {([["Row above", () => editor?.chain().focus().addRowBefore().run()], ["Row below", () => editor?.chain().focus().addRowAfter().run()], ["Delete row", () => editor?.chain().focus().deleteRow().run()],
                ["Column left", () => editor?.chain().focus().addColumnBefore().run()], ["Column right", () => editor?.chain().focus().addColumnAfter().run()], ["Delete column", () => editor?.chain().focus().deleteColumn().run()],
                ["Header row", () => editor?.chain().focus().toggleHeaderRow().run()], ["Delete table", () => editor?.chain().focus().deleteTable().run()]] as [string, () => void][]).map(([l, f]) => (
                <button key={l} type="button" onMouseDown={(e) => e.preventDefault()} onClick={f} className="rounded border border-navy/25 px-1.5 py-0.5 text-navy hover:border-cobalt">{l}</button>
              ))}
            </span>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!readOnly && <button type="button" onClick={() => void doSave()} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt"><Save className="h-3.5 w-3.5" aria-hidden="true" /> Save now</button>}
        {canComment && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => startComment()} title="Comment on the selected words" className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt"><MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" /> Comment</button>}
        <More label="Versions" buttonClassName="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt">
          {!readOnly && (labelOpen ? (
              <span className="flex items-center gap-1">
                <label className="sr-only" htmlFor="ms-label">Version name</label>
                <input id="ms-label" value={saveLabel} maxLength={120} onChange={(e) => setSaveLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void saveVersion()} placeholder="Name this version" className="w-44 rounded border border-navy/25 px-2 py-1 text-xs" autoFocus />
                <button type="button" onClick={() => void saveVersion()} className="rounded-md bg-cobalt px-2.5 py-1 text-xs font-medium text-white hover:bg-cobalt-dark">Save version</button>
                <button type="button" onClick={() => setLabelOpen(false)} className="rounded-md border border-navy/25 px-2.5 py-1 text-xs text-navy">Cancel</button>
              </span>
            ) : <button type="button" onClick={() => setLabelOpen(true)} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt">Save a named version</button>)}
          <button type="button" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt"><History className="h-3.5 w-3.5" aria-hidden="true" /> History</button>
        </More>
        <More label="Export" buttonClassName="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt">
          <button type="button" disabled={!!exporting} onClick={() => void exportDoc("docx")} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt disabled:opacity-50"><ServiceIcon kind="word" /> {exporting === "docx" ? "Preparing..." : "Word (.docx)"}</button>
          <button type="button" disabled={!!exporting} onClick={() => void exportDoc("pdf")} title="Opens the print dialog. Choose Save as PDF as the destination." className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt disabled:opacity-50"><Printer className="h-3.5 w-3.5" aria-hidden="true" /> {exporting === "pdf" ? "Preparing..." : "PDF"}</button>
          <SaveToCloud convert="document" make={makeDocx} onLink={async (f) => { const r = await linkCloudCopy(studyId, id, f.provider, f.id); setCloudKey((k) => k + 1); return r.error ?? null; }} />
        </More>
        <button type="button" onClick={() => setShowLayout((v) => !v)} aria-expanded={showLayout} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt">Page layout</button>
        <button type="button" onClick={openAiTools} className="inline-flex items-center gap-1.5 rounded-md border border-cobalt px-3 py-1.5 text-xs font-medium text-cobalt-dark hover:bg-soft lg:hidden"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> AI tools</button>
        <button type="button" onClick={() => setFocus((f) => !f)} aria-pressed={focus} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt">{focus ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />} {focus ? "Exit focus (Esc)" : "Focus mode"}</button>
      </div>

      <CloudCopies studyId={studyId} manuscriptId={id} title={title} makeDocx={makeDocx} reload={resolveLoad} beforeSync={async () => { if (!readOnly) await doSave(); }} refreshKey={cloudKey} />
      {showLayout && <LayoutPanel manuscriptId={id} layout={layout} setLayout={setLayout} onClose={() => setShowLayout(false)} myOrcid={myOrcid} />}
      {showHistory && (
        <div className="mt-3">
          <HistoryPanel studyId={studyId} manuscriptId={id} readOnly={readOnly} items={items} style={styleState.style} getRevision={() => revision.current} flush={async () => { if (!dirty.current) return true; return doSave(); }} onRestored={restored} onClose={() => setShowHistory(false)} />
        </div>
      )}

      <div className={`mt-3 grid gap-4 ${focus ? "" : "lg:grid-cols-[minmax(0,1fr)_20rem]"}`}>
        <div className={`min-w-0 ${focus ? "mx-auto w-full max-w-3xl" : ""}`}>
          <CitationCtx.Provider value={ctx}>
            <AiDraftCtx.Provider value={draftCtx}>
            <article className="rounded-md border border-line bg-white px-5 py-6 shadow-sm sm:px-10">
              <EditorContent editor={editor} />
              {formatted && formatted.bibliographyHtml.length > 0 && (
                <section aria-labelledby="bib-h" className="mt-8 border-t border-line pt-4">
                  <h2 id="bib-h" className="text-lg font-semibold text-navy">References</h2>
                  <p className="text-xs text-navy/60">Built automatically from your citations in {styleState.style?.title ?? "the chosen style"}. Not editable here.</p>
                  <div className="manuscript-bib mt-3 text-sm" dangerouslySetInnerHTML={{ __html: formatted.bibliographyHtml.join("\n") }} />
                </section>
              )}
            </article>
            </AiDraftCtx.Provider>
          </CitationCtx.Provider>
        </div>

        {!focus && (
          <aside ref={panelRef} aria-label="Manuscript tools" className="min-w-0 scroll-mt-3">
            <div role="tablist" aria-label="Side panel" className="flex rounded-md border border-line bg-white p-0.5 text-sm">
              {([["outline", "Outline"], ["refs", "References"], ["comments", "Comments"], ["style", "Journal"], ["ai", "AI"]] as const).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex-1 rounded px-2 py-1.5 ${tab === k ? "bg-soft font-medium text-cobalt" : "text-navy hover:bg-soft/50"}`}>{l}</button>
              ))}
            </div>
            <div role="tabpanel" className="mt-2 rounded-md border border-line bg-white p-3 text-sm">
              {tab === "outline" && (
                <>
                  {heads.length === 0 ? <p className="text-navy/60">Headings you add will appear here.</p> : (
                    <ol className="space-y-1">
                      {heads.map((h, i) => {
                        const hint = hintFor(manuscript.template, h.text);
                        const w = sections[i]?.words ?? 0;
                        return (
                          <li key={i} style={{ paddingLeft: `${(h.level - 1) * 12}px` }}>
                            <div className="flex flex-wrap items-start gap-x-1">
                            <button type="button" onClick={() => goToHeading(i)} className="block min-w-0 flex-1 text-left text-navy hover:text-cobalt"><span className="font-medium">{h.text || "(empty heading)"}</span> <span className="text-xs text-navy/55">{w.toLocaleString()} words</span></button>
                            {hint && <Hint label={`What goes under ${h.text}`} compact className="pt-0.5 [&[open]]:basis-full"><p>{hint}</p></Hint>}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {tpl.guideline && <p className="mt-3 text-xs text-navy/65">This template follows the headings of {tpl.guideline}</p>}
                  {reportsResults(manuscript.template) && hasProtocolBlocks(docSnap) && <p role="note" className="mt-3 rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">{TENSE_NOTE}</p>}
                  {uncited.length > 0 && (
                    <details className="mt-3 border-t border-line pt-2">
                      <summary className="cursor-pointer text-xs font-medium text-navy">{uncited.length} paragraph{uncited.length === 1 ? "" : "s"} with no citation</summary>
                      <p className="mt-1 text-xs text-navy/60">Paragraphs of {MIN_WORDS} words or more in the introduction, literature review or discussion that cite nothing. Some will be your own reasoning; check the others need a source.</p>
                      <ul className="mt-1.5 space-y-1.5">
                        {uncited.map((u) => (
                          <li key={u.block}>
                            <button type="button" onClick={() => goToBlock(u.block)} className="block text-left text-xs text-navy hover:text-cobalt"><span className="text-navy/55">{u.section}:</span> {u.excerpt}</button>
                            <button type="button" onClick={() => { goToBlock(u.block); setAiTool("support"); setTab("ai"); }} className="text-xs text-cobalt underline">Find support with AI</button>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
              {tab === "refs" && (
                <>
                  {!readOnly && <button type="button" onClick={() => setCiteDialog({ pos: null, items: [] })} className="mb-2 rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark">Insert a citation</button>}
                  <p className="text-xs text-navy/65">{references.length} reference{references.length === 1 ? "" : "s"} in this study. {formatted ? `${formatted.uncited.length} not cited yet.` : ""}</p>
                  <ul className="mt-2 space-y-1.5">
                    {pickRefs.map((r) => {
                      const cells = notes[r.id];
                      const filled = cells ? noteColumns.filter((c) => cells[c.id]) : [];
                      return (
                        <li key={r.id} className="text-xs text-navy">
                          <span className={formatted?.uncited.includes(r.id) ? "text-navy/60" : "font-medium"}>{r.title}</span>
                          <span className="block text-navy/55">{r.authorsText}{r.year ? ` (${r.year})` : ""}{formatted?.uncited.includes(r.id) ? " · not cited" : ""}</span>
                          {filled.length > 0 && (
                            <details className="mt-1 rounded bg-paper px-2 py-1">
                              <summary className="cursor-pointer text-teal-ink">Your notes{cells.findings ? `: ${cells.findings.slice(0, 80)}${cells.findings.length > 80 ? "..." : ""}` : ""}</summary>
                              <dl className="mt-1 space-y-1">
                                {filled.map((c) => <div key={c.id}><dt className="font-medium text-navy/75">{c.label}</dt><dd className="whitespace-pre-line text-navy/85">{cells[c.id]}</dd></div>)}
                              </dl>
                            </details>
                          )}
                          {(pdfs[r.id] ?? []).map((pdf) => (
                            <details key={pdf.id} className="mt-1 rounded bg-paper px-2 py-1">
                              <summary className="cursor-pointer text-navy/80">PDF{pdf.highlights.length ? `: ${pdf.highlights.length} highlight${pdf.highlights.length === 1 ? "" : "s"}` : ""}</summary>
                              <a href={`/library/${pdf.id}`} target="_blank" rel="noopener" className="text-cobalt underline">Open the PDF</a>
                              {pdf.highlights.length > 0 && (
                                <ul className="mt-1 space-y-1.5">
                                  {pdf.highlights.map((h, i) => (
                                    <li key={i}>
                                      <span className="block italic text-navy/85">&ldquo;{h.quote}&rdquo;</span>
                                      {h.note && <span className="block text-navy/70">{h.note}</span>}
                                      <a href={`/library/${pdf.id}?page=${h.page}`} target="_blank" rel="noopener" className="text-cobalt underline">PDF page {h.page}</a>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </details>
                          ))}
                          {!readOnly && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => citeNow(r.id)} className="mt-0.5 text-cobalt underline">Cite here</button>}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-3 text-xs"><Link href={`/studies/${studyId}/references`} className="text-cobalt underline">Manage references</Link> · <Link href={`/studies/${studyId}/evidence`} className="text-cobalt underline">Evidence table</Link> · <Link href={`/literature?study=${studyId}`} className="text-cobalt underline">Find papers</Link></p>
                </>
              )}
              {tab === "comments" && (
                <>
                  <ChangesPanel editor={editor} canResolve={!readOnly} tick={docTick} />
                  <CommentsPanel studyId={studyId} manuscriptId={id} editor={editor} canComment={canComment} draft={commentDraft} onDraftDone={() => setCommentDraft(null)}
                    active={activeThread} setActive={setActiveThread} docTick={docTick} />
                  {canComment && !commentDraft && <button type="button" onClick={() => startComment(true)} className="mt-3 text-xs text-cobalt underline">Comment on the whole manuscript</button>}
                </>
              )}
              {tab === "ai" && (
                <AiPanel studyId={studyId} manuscriptId={id} editor={editor} readOnly={readOnly} canComment={canComment} docSnap={docSnap} tool={aiTool} setTool={setAiTool}
                  flush={async () => { if (!dirty.current) return true; return doSave(); }}
                  snapshot={async (label) => { if (readOnly) return false; dirty.current = true; return doSave(label); }}
                  onMessage={setMessage} onSuggest={() => suggestRef.current()}
                  onReferenceAdded={(row) => setReferences((all) => (all.some((x) => x.id === row.id) ? all : [...all, row]))} checkRefs={checkRefs}
                  template={manuscript.template} />
              )}
              {tab === "style" && (
                <>
                  <JournalPanel studyId={studyId} manuscriptId={id} initial={manuscript.targetJournal} initialReview={manuscript.journalReview ?? null} canReview={canComment || !readOnly}
                    flush={async () => { if (!dirty.current) return true; return doSave(); }} onShow={(q) => !!editor && showQuote(editor, q)} styleId={styleState.styleId} checkRefs={checkRefs} readOnly={readOnly} doc={docSnap} template={manuscript.template} title={title} initialCustom={manuscript.customJournal ?? null} citedCount={citedCount}
                    layout={layout} onLayout={(l) => { setLayout(l); saveLayout(id, l); }} onStyle={styleState.setStyleId}
                    onInsert={(nodes) => { if (editor) editor.chain().focus().insertContentAt(editor.state.doc.content.size, nodes).scrollIntoView().run(); }}
                    onMessage={setMessage} />
                  <p className="mt-4 border-t border-line pt-3 text-xs font-medium text-navy">Citation style</p>
                  <StylePicker styleId={styleState.styleId} setStyleId={styleState.setStyleId} style={styleState.style} busy={styleState.busy} error={styleState.error ?? formatError} idPrefix="ms" />
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {protocolDialog && editor && <ProtocolBlockDialog studyId={studyId} editor={editor} onClose={() => setProtocolDialog(false)} onMessage={setMessage} />}
      {draftDialog && editor && <DraftResultsDialog studyId={studyId} editor={editor} onClose={() => setDraftDialog(false)} onMessage={setMessage} />}
      {resultsDialog && editor && <ResultsByObjectiveDialog studyId={studyId} userId={userId} manuscriptId={id} editor={editor} onClose={() => setResultsDialog(false)} onMessage={setMessage} />}
      {figureDialog && editor && <LinkedFigureDialog studyId={studyId} userId={userId} manuscriptId={id} editor={editor} onClose={() => setFigureDialog(false)} onMessage={setMessage} />}
      {reviewDialog && editor && <ReviewInsertDialog studyId={studyId} userId={userId} manuscriptId={id} editor={editor} onClose={() => setReviewDialog(false)} onMessage={setMessage} />}
      {tableDialog && editor && <LinkedTableDialog studyId={studyId} editor={editor} onClose={() => setTableDialog(false)} onMessage={setMessage} />}
      {citeDialog && <CitationDialog refs={pickRefs} initial={citeDialog.items} studyId={studyId} onAdd={addReferenceHere} onSubmit={insertCitation} onRemove={citeDialog.pos !== null ? removeCitation : undefined} onClose={() => setCiteDialog(null)} />}
    </div>
  );
}
