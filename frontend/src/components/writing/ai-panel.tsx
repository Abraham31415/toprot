"use client";

import { useEffect, useMemo, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { citeOffset, sentenceSpans } from "@/lib/protocol/background-cites";
import { postComment } from "@/app/studies/[id]/review/actions";
import { fillMissingAbstracts, getProtocolSnapshot, saveFoundWork } from "@/app/studies/[id]/writing/actions";
import { filePdf, pdfsInLibraryForDois, savePdfFromDoi } from "@/app/library/actions";
import {
  checkMethodsAgainstProtocol, draftSection, findSupport, findSupportOutside, getDraftingSetting, reviewSection, rewritePassage, sectionIdeas, setDraftingAllowed,
  type ConsistencyOutcome, type DraftMaterial, type DraftOutcome, type SupportOutcome, type WebSupportOutcome,
} from "@/app/studies/[id]/writing/ai-actions";
import type { RefRow } from "@/lib/refs/convert";
import { citationCheck, citationIssueCount, type CheckRef, type CitationCheck } from "@/lib/writing/checks";
import { anchorFor, buildTextIndex, findAnchor, type Anchor } from "@/lib/writing/anchors";
import { docSections, draftToNodes, LANGUAGES, REWRITE_MODES, untracedResultNumbers, VOICES, type Voice, type NumberIssue, type ReviewComment, type RewriteMode, type RewriteResult } from "@/lib/writing/ai";
import type { Doc } from "@/lib/writing/doc";
import { Hint } from "@/components/ds/hint";
import { LogoLoader } from "@/components/brand/logo-loader";
import { ButtonLogo } from "@/components/brand/button-logo";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import { OutlineEditor, pointsFromIdeas, type OutlinePoint } from "./outline-editor";
import { showQuote } from "./show-quote";
import { ReportingCheck } from "./reporting-check";
import { findBackgroundPapers, type FindOutcome } from "@/app/studies/[id]/protocol/background-actions";
import { searchWords } from "@/lib/protocol/background-ai";

export type AiTool = "rewrite" | "review" | "support" | "check" | "draft";

const btn = "rounded-md border border-navy/25 px-2.5 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50";
const primary = "rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50";
/** A button whose search is running stays at full strength (it is disabled, but not greyed out) so its animated logo shows clearly. */
const busyLook = (cls: string) => cls.replace(/\bdisabled:opacity-\d+\b/, "");
const box = "w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const newKey = () => crypto.randomUUID();
const credits = (n: number) => (n > 0 ? `Used ${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credit${n === 1 ? "" : "s"}.` : "No AI credits were used.");
const RELATION: Record<string, string> = { supports: "Supports", partly: "Partly supports", contradicts: "Contradicts" };
const KIND: Record<string, string> = { clarity: "Clarity", argument: "Argument", evidence: "Evidence", structure: "Structure", consistency: "Consistency", differs: "Differs", missing_in_manuscript: "Missing in the manuscript", not_in_protocol: "Not in the protocol" };

type Sel = { from: number; to: number; text: string };

/** The selected text, if it lies inside one paragraph and holds no citation or other inline object. */
function plainSelection(editor: Editor): Sel | { error: string } | null {
  const { from, to, $from, $to } = editor.state.selection;
  if (from === to) return null;
  if (!$from.sameParent($to)) return { error: "Select text inside one paragraph." };
  let atom = false;
  editor.state.doc.nodesBetween(from, to, (n) => { if (n.isInline && !n.isText) atom = true; });
  if (atom) return { error: "The selection contains a citation. Select text without citations to rewrite it." };
  return { from, to, text: editor.state.doc.textBetween(from, to, " ") };
}

/** A text block's text and, for each character, its position in the document. Citations and other inline objects have no character. */
function textWithPositions(parent: PMNode, start: number): { text: string; pos: number[]; end: number } {
  let text = "";
  const pos: number[] = [];
  parent.forEach((child, offset) => {
    if (!child.isText || !child.text) return;
    for (let i = 0; i < child.text.length; i++) pos.push(start + offset + i);
    text += child.text;
  });
  return { text, pos, end: start + parent.content.size };
}

/**
 * The claim to find support for: the selection's text, or the sentence the cursor is in. `at` is where its citation goes: inside the
 * sentence, after its last word and before its full stop, as a citation should sit.
 */
function claimAtCursor(editor: Editor): { text: string; at: number } | null {
  const { from, to, $from, $to } = editor.state.selection;
  if (from !== to) {
    const text = editor.state.doc.textBetween(from, to, " ");
    if (!$to.parent.isTextblock) return { text, at: to };
    const { pos, end } = textWithPositions($to.parent, $to.start());
    const k = pos.filter((p) => p < to).length - (text.length - citeOffset(text));
    return { text, at: k >= 0 && k < pos.length ? pos[k] : Math.min(to, end) };
  }
  if (!$from.parent.isTextblock || !$from.parent.textContent.trim()) return null;
  const { text, pos, end } = textWithPositions($from.parent, $from.start());
  const cursor = pos.filter((p) => p < from).length;
  const spans = sentenceSpans(text);
  const [a, b] = spans.find(([, e]) => cursor <= e) ?? spans[spans.length - 1] ?? [0, text.length];
  const claim = text.slice(a, b);
  const k = a + citeOffset(claim);
  return { text: claim, at: k < pos.length ? pos[k] : end };
}

function anchorOf(editor: Editor, quote: string | null): Anchor | null {
  if (!quote) return null;
  const index = buildTextIndex(editor.state.doc as never);
  const chars = findAnchor(index, { exact: quote });
  return chars ? anchorFor(index, chars[0], chars[1]) : null;
}

/**
 * AI help beside the manuscript. Every result has been checked on the server against the text it came from: quotes are found word for
 * word, numbers traced, and citations limited to references saved in the project. Nothing changes the manuscript until the user
 * chooses to apply it, and an applied draft is preceded by a saved version in History.
 */
export function AiPanel({ studyId, manuscriptId, editor, readOnly, canComment, docSnap, tool, setTool, flush, snapshot, onMessage, onSuggest, onReferenceAdded, checkRefs, template }: {
  studyId: string; manuscriptId: string; editor: Editor | null; readOnly: boolean; canComment: boolean; docSnap: Doc;
  /** The manuscript's template. A protocol's literature review has no Methods to compare with the protocol. */
  template?: string;
  tool: AiTool; setTool: (t: AiTool) => void;
  /** Saves pending edits. */
  flush: () => Promise<boolean>;
  /** Saves a named version in History. */
  snapshot: (label: string) => Promise<boolean>;
  onMessage: (m: string | null) => void;
  /** Asks for a next-sentence suggestion at the cursor (the same as Ctrl+Space). */
  onSuggest: () => void;
  /** A reference was saved to the project from here (a paper found online), so the editor can show and format it. */
  onReferenceAdded: (row: RefRow & { id: string }) => void;
  /** The project's references, with whether each has an abstract or a PDF, for the citation check. */
  checkRefs: CheckRef[];
}) {
  const [busy, setBusy] = useState<AiTool | "ideas" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** Standard or Deep for the tools that offer it (Review, Check and Draft). */
  const [aiMode, setAiMode] = useState<AiMode>("standard");
  const sections = useMemo(() => docSections(docSnap), [docSnap]);
  const tools: { id: AiTool; label: string; show: boolean }[] = [
    { id: "rewrite", label: "Rewrite", show: !readOnly },
    { id: "review", label: "Review", show: canComment || !readOnly },
    { id: "support", label: "Find support", show: canComment || !readOnly },
    { id: "check", label: "Check", show: true },
    { id: "draft", label: "Draft", show: !readOnly },
  ];
  const visible = tools.filter((t) => t.show);
  const current = visible.some((t) => t.id === tool) ? tool : visible[0].id;

  async function go<T>(which: AiTool | "ideas", f: () => Promise<{ value: T; credits: number } | { error: string }>, done: (v: T) => void) {
    setBusy(which); setError(null); setNote(null);
    try {
      const r = await f();
      if ("error" in r) { setError(r.error); return; }
      done(r.value);
      setNote(credits(r.credits));
    } catch { setError("The request failed. Try again."); }
    finally { setBusy(null); }
  }

  // ---- Rewrite ----
  const [mode, setMode] = useState<RewriteMode>("clarify");
  const [voice, setVoice] = useState<Voice>("active");
  const [language, setLanguage] = useState<string>("English");
  const [rewrite, setRewrite] = useState<{ sel: Sel; result: RewriteResult } | null>(null);
  const runRewrite = () => {
    if (!editor) return;
    const sel = plainSelection(editor);
    if (!sel) { setError("Select the words you want to rewrite first."); return; }
    if ("error" in sel) { setError(sel.error); return; }
    setRewrite(null);
    void go("rewrite", () => rewritePassage(studyId, manuscriptId, mode, sel.text, newKey(), mode === "voice" ? voice : mode === "translate" ? language : null), (result) => setRewrite({ sel, result }));
  };
  const applyRewrite = () => {
    if (!editor || !rewrite) return;
    const { from, to, text } = rewrite.sel;
    if (to > editor.state.doc.content.size || editor.state.doc.textBetween(from, to, " ") !== text) { setError("The passage has changed since the suggestion was made. Select it again and ask for a new suggestion."); return; }
    editor.chain().focus().insertContentAt({ from, to }, { type: "text", text: rewrite.result.text }).scrollIntoView().run();
    setRewrite(null); onMessage("Suggestion applied. Undo (Ctrl+Z) brings your original wording back.");
  };

  // ---- Review ----
  const [reviewIdx, setReviewIdx] = useState(0);
  const [review, setReview] = useState<{ title: string; comments: (ReviewComment & { posted?: boolean })[] } | null>(null);
  const runReview = () => {
    if (!editor) return;
    const s = docSections(editor.getJSON() as Doc)[reviewIdx];
    if (!s) { setError("Add headings to your manuscript, then choose a section to review."); return; }
    setReview(null);
    void go("review", () => reviewSection(studyId, manuscriptId, s.title, s.text, newKey(), aiMode), (comments) => setReview({ title: s.title, comments }));
  };
  const postAsComment = async (body: string, quote: string | null): Promise<boolean> => {
    if (!editor) return false;
    const r = await postComment(studyId, `manuscript:${manuscriptId}`, body.slice(0, 4000), null, anchorOf(editor, quote));
    if (r.error) { setError(r.error); return false; }
    return true;
  };

  // ---- Support ----
  const [support, setSupport] = useState<{ claim: string; at: number; out: SupportOutcome } | null>(null);
  const [cited, setCited] = useState<Set<string>>(new Set());
  const [web, setWeb] = useState<WebSupportOutcome | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [savedWeb, setSavedWeb] = useState<Map<number, string>>(new Map());
  const [abstracts, setAbstracts] = useState<{ busy: boolean; text: string | null; tried: string[] }>({ busy: false, text: null, tried: [] });
  const runSupport = () => {
    if (!editor) return;
    const c = claimAtCursor(editor);
    if (!c) { setError("Select a claim, or put the cursor in a sentence, to find support for it."); return; }
    setSupport(null); setCited(new Set()); setWeb(null); setSavedWeb(new Map());
    void go("support", () => findSupport(studyId, manuscriptId, c.text, newKey()), (out) => setSupport({ claim: c.text, at: c.at, out }));
  };
  const runWeb = () => {
    if (!support) return;
    setWeb(null); setSavedWeb(new Map());
    void go("support", () => findSupportOutside(studyId, manuscriptId, support.claim, newKey()), (out) => setWeb(out));
  };
  // A free PDF of a saved paper goes into the user's library too, filed under this project (reorganisation plan, PR 8). Best effort:
  // most papers have no free PDF, and nothing more is said then.
  const fileFreePdf = (doi: string, refId: string, said: string) => {
    void (async () => {
      // A paper already in the library is filed, not downloaded again, so it is stored and counted once.
      const existing = Object.values(await pdfsInLibraryForDois([doi]))[0];
      if (existing) { if (!(await filePdf(existing, studyId)).error) onMessage(`${said} Its PDF, already in your library, is now filed under this project.`); return; }
      const pdf = await savePdfFromDoi(doi, { studyId, referenceId: refId });
      if (pdf.ok) onMessage(`${said} Its free PDF was saved to your library, filed under this project.`);
      else if (pdf.duplicateOf && !(await filePdf(pdf.duplicateOf, studyId)).error) onMessage(`${said} Its PDF, already in your library, is now filed under this project.`);
    })().catch(() => undefined);
  };
  // Papers for a heading (PR 12): the same search as the protocol's Background, started from a heading or an objective heading.
  const [headingIdx, setHeadingIdx] = useState(0);
  const [headingPapers, setHeadingPapers] = useState<{ title: string; out: FindOutcome } | null>(null);
  const [headingSaved, setHeadingSaved] = useState<Set<number>>(new Set());
  const runHeadingSearch = async () => {
    const s = sections[headingIdx];
    if (!s?.title.trim()) { setError("Choose a heading to find papers for."); return; }
    setBusy("support"); setError(null); setNote(null); setHeadingPapers(null); setHeadingSaved(new Set());
    try {
      const r = await findBackgroundPapers(studyId, searchWords(s.title, 8).join(" "));
      if (r.error || !r.value) setError(r.error ?? "The search failed.");
      else { setHeadingPapers({ title: s.title, out: r.value }); setNote("Searched without AI: no credits were used."); }
    } catch { setError("The search failed. Try again."); }
    finally { setBusy(null); }
  };
  const saveHeadingPaper = async (i: number) => {
    const p = headingPapers?.out.papers[i];
    if (!p) return;
    setSaving(i); setError(null);
    try {
      const r = await saveFoundWork(studyId, p.work);
      if (!r.row) { setError(r.error ?? "The paper could not be saved."); return; }
      onReferenceAdded(r.row);
      setHeadingSaved((x) => new Set(x).add(i));
      const said = r.existed ? "This paper was already in the project's references." : "Saved to the project's references. Cite it where you use it.";
      onMessage(said);
      if (p.work.doi) fileFreePdf(p.work.doi, r.row.id, said);
    } finally { setSaving(null); }
  };
  const saveAndCite = async (i: number) => {
    const m = web?.matches[i];
    if (!m?.work || !editor || !support) return;
    setSaving(i); setError(null);
    try {
      const r = await saveFoundWork(studyId, m.work);
      if (!r.row) { setError(r.error ?? "The paper could not be saved."); return; }
      onReferenceAdded(r.row);
      setSavedWeb((x) => new Map(x).set(i, r.row!.id));
      citeAt(r.row.id);
      const said = `${r.existed ? "This paper was already saved, so it was cited." : "Saved to the project's references and cited in the sentence."} Check it says what you mean before keeping it.`;
      onMessage(said);
      if (m.work.doi) fileFreePdf(m.work.doi, r.row.id, said);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally { setSaving(null); }
  };
  const fetchAbstracts = async () => {
    setAbstracts((a) => ({ ...a, busy: true, text: null }));
    try {
      const r = await fillMissingAbstracts(studyId, abstracts.tried);
      if (r.error) { setAbstracts((a) => ({ ...a, busy: false, text: r.error! })); return; }
      const parts = [
        r.checked ? `Found ${r.filled} abstract${r.filled === 1 ? "" : "s"} for ${r.checked} reference${r.checked === 1 ? "" : "s"} checked.` : "No more references can be looked up.",
        r.remaining ? `${r.remaining} more to check: run it again.` : "",
        r.withoutId ? `${r.withoutId} have no DOI or PubMed ID, so add their abstracts in References.` : "",
        r.filled ? "Run Find support again to include them." : "",
      ];
      setAbstracts((a) => ({ busy: false, text: parts.filter(Boolean).join(" "), tried: [...a.tried, ...(r.notFound ?? [])] }));
    } catch {
      setAbstracts((a) => ({ ...a, busy: false, text: "Could not reach the server. Try again." }));
    }
  };
  const citeAt = (refId: string, locator?: string) => {
    if (!editor || !support) return;
    const at = Math.min(support.at, editor.state.doc.content.size);
    const item = locator ? { id: refId, locator } : { id: refId };
    // A second paper for the same claim joins the citation already there, as one group: "(Smith, 2020; Lee, 2021)".
    const $at = editor.state.doc.resolve(at);
    const before = $at.nodeBefore?.type.name === "citation" ? at - $at.nodeBefore.nodeSize : null;
    if (before !== null) {
      const items = ($at.nodeBefore!.attrs.items as { id: string }[]).filter((i) => i.id !== refId);
      editor.chain().focus().setNodeSelection(before).updateAttributes("citation", { items: [...items, item] }).scrollIntoView().run();
    } else {
      const space = at > 0 && !/\s$/.test(editor.state.doc.textBetween(Math.max(0, at - 1), at, " ", " ")) ? [{ type: "text", text: " " }] : [];
      editor.chain().focus().insertContentAt(at, [...space, { type: "citation", attrs: { items: [item] } }]).scrollIntoView().run();
    }
    setCited((s) => new Set(s).add(refId));
    onMessage(`Citation added to the sentence${locator ? `, with page ${locator}` : ""}. Check it says what you mean before keeping it.`);
  };

  // ---- Check ----
  const [citeCheck, setCiteCheck] = useState<CitationCheck | null>(null);
  const runCiteCheck = () => {
    if (!editor) return;
    setError(null);
    setCiteCheck(citationCheck(editor.getJSON() as Doc, checkRefs));
    setNote("Checked without AI: no credits were used.");
  };
  const goTo = (sentence: string, thenSupport = false) => {
    if (!editor) return;
    if (!showQuote(editor, sentence)) { setError("That sentence is no longer in the text. Run the check again."); return; }
    if (thenSupport) setTool("support");
  };
  const methodsIdx = Math.max(0, sections.findIndex((s) => /method/i.test(s.title)));
  const [checkIdx, setCheckIdx] = useState<number | null>(null);
  const [numbers, setNumbers] = useState<NumberIssue[] | null>(null);
  const [consistency, setConsistency] = useState<(ConsistencyOutcome & { posted: Set<number> }) | null>(null);
  const runNumbers = async () => {
    if (!editor) return;
    setBusy("check"); setError(null); setNote(null);
    // The protocol counts as a source for numbers such as the planned sample size.
    const p = await getProtocolSnapshot(studyId).catch(() => ({ snapshot: undefined }));
    setNumbers(untracedResultNumbers(editor.getJSON() as Doc, p.snapshot ? [JSON.stringify(p.snapshot)] : []));
    setNote("Compared without AI: no credits were used."); setBusy(null);
  };
  const runConsistency = () => {
    if (!editor) return;
    const s = docSections(editor.getJSON() as Doc)[checkIdx ?? methodsIdx];
    if (!s) { setError("Add a Methods heading to your manuscript first."); return; }
    setConsistency(null);
    void go("check", () => checkMethodsAgainstProtocol(studyId, manuscriptId, s.text, newKey(), aiMode), (out) => setConsistency({ ...out, posted: new Set() }));
  };

  // ---- Draft ----
  const [setting, setSetting] = useState<{ allowed: boolean; canChange: boolean; available: boolean } | null>(null);
  useEffect(() => {
    if (current !== "draft" || setting) return;
    let live = true;
    void getDraftingSetting(studyId).then((s) => { if (live) setSetting(s); });
    return () => { live = false; };
  }, [current, setting, studyId]);
  const [draftIdx, setDraftIdx] = useState(0);
  const [brief, setBrief] = useState("");
  const [draft, setDraft] = useState<{ title: string; out: DraftOutcome } | null>(null);
  // Ideas first: points from the project's material that the author picks, edits and orders into the outline the draft follows.
  const [plan, setPlan] = useState<{ title: string; material: DraftMaterial; points: OutlinePoint[]; missing: string[] } | null>(null);
  const chosen = plan ? plan.points.filter((p) => p.on && p.text.trim()).map((p) => p.text.trim()) : [];
  const draftStep = draft ? 3 : plan ? 2 : 1;
  const runIdeas = async () => {
    const s = sections[draftIdx];
    if (!s) { setError("Add the section's heading to your manuscript first, then choose it here."); return; }
    setDraft(null);
    await flush();
    void go("ideas", () => sectionIdeas(studyId, manuscriptId, s.title, brief, newKey()), (out) => {
      if (!out.ideas.ideas.length) { setError("No points could be drawn from your material for this section. Save references or PDFs on its topic, or add your own points and draft from them."); }
      setPlan({ title: s.title, material: out.material, points: pointsFromIdeas(out.ideas.ideas), missing: out.ideas.missing });
    });
  };
  const runDraft = async (useOutline: boolean) => {
    const s = useOutline && plan ? sections.find((x) => x.title === plan.title) ?? sections[draftIdx] : sections[draftIdx];
    if (!s) { setError("Add the section's heading to your manuscript first, then choose it here."); return; }
    if (useOutline && !chosen.length) { setError("Tick at least one point to draft from."); return; }
    setDraft(null);
    // The server drafts from the saved manuscript (its tables), so pending edits are saved first.
    await flush();
    void go("draft", () => draftSection(studyId, manuscriptId, s.title, brief, newKey(), useOutline ? chosen : undefined, aiMode), (out) => setDraft({ title: s.title, out }));
  };
  const materialLine = (m: DraftMaterial) => [m.protocol && "the protocol", m.references && `${m.references} reference abstract${m.references === 1 ? "" : "s"}`, m.passages && `${m.passages} PDF passage${m.passages === 1 ? "" : "s"}`, m.notes && `${m.notes} set${m.notes === 1 ? "" : "s"} of reading notes`, m.tables && "this manuscript's tables"].filter(Boolean).join(", ");
  const insertDraft = async () => {
    if (!editor || !draft) return;
    const nodes = draftToNodes(draft.out.draft);
    if (!nodes.length) return;
    const label = `Before AI draft: ${draft.title}`.slice(0, 120);
    if (!(await snapshot(label))) { setError("Could not save a version before inserting the draft, so nothing was inserted. Try again."); return; }
    editor.chain().focus().insertContent(nodes).scrollIntoView().run();
    setDraft(null); setPlan(null);
    onMessage(`Draft inserted at the cursor. Your text before it is in History as "${label}".`);
  };
  const toggleDrafting = async (allowed: boolean) => {
    const r = await setDraftingAllowed(studyId, allowed);
    if (r.error) setError(r.error); else setSetting((s) => (s ? { ...s, allowed } : s));
  };

  const sectionPicker = (id: string, value: number, set: (i: number) => void) => (
    <>
      <label htmlFor={id} className="sr-only">Section</label>
      <select id={id} value={value} onChange={(e) => set(Number(e.target.value))} className={box}>
        {sections.length === 0 && <option value={0}>No headings yet</option>}
        {sections.map((s) => <option key={s.index} value={s.index}>{`${"  ".repeat(Math.max(0, s.level - 1))}${s.title || "(empty heading)"}`}</option>)}
      </select>
    </>
  );
  const quoteBtn = (q: string) => (
    <button type="button" onClick={() => { if (editor && !showQuote(editor, q)) setError("Those words are no longer in the text."); }} className="block w-full text-left text-xs italic text-navy/70 hover:text-cobalt">&ldquo;{q.length > 220 ? `${q.slice(0, 220)}...` : q}&rdquo;</button>
  );

  return (
    <div className="space-y-3">
      <div role="group" aria-label="AI tools" className="flex flex-wrap gap-1">
        {visible.map((t) => (
          <button key={t.id} type="button" aria-pressed={current === t.id} onClick={() => { setTool(t.id); setError(null); setNote(null); }}
            className={`rounded-md px-2 py-1 text-xs ${current === t.id ? "bg-soft font-medium text-cobalt" : "text-navy hover:bg-soft/50"}`}>{t.label}</button>
        ))}
      </div>
      {(current === "review" || current === "check" || current === "draft") && <AiModeSwitch value={aiMode} onChange={setAiMode} disabled={!!busy} />}

      {current === "rewrite" && (
        <section aria-label="Rewrite">
          <Hint label="About this tool">Select a passage in one paragraph, choose how to rewrite it, and compare before you apply. Facts, numbers and citations are never added.</Hint>
          <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label="How to rewrite">
            {(Object.keys(REWRITE_MODES) as RewriteMode[]).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`${btn} ${mode === m ? "border-cobalt bg-soft text-cobalt" : ""}`}>{REWRITE_MODES[m].label}</button>
            ))}
          </div>
          {mode === "voice" && (
            <div className="mt-2 flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Which voice">
              <span className="text-xs text-navy/70">Into the</span>
              {(Object.keys(VOICES) as Voice[]).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={voice === v} onClick={() => setVoice(v)} className={`${btn} ${voice === v ? "border-cobalt bg-soft text-cobalt" : ""}`}>{VOICES[v].label}</button>
              ))}
              <span className="text-xs text-navy/70">voice</span>
            </div>
          )}
          {mode === "translate" && (
            <label className="mt-2 flex items-center gap-2 text-xs text-navy/70">Into
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded border border-navy/25 bg-white px-2 py-1 text-xs text-navy">
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          )}
          <AiButton onMouseDown={(e) => e.preventDefault()} onClick={runRewrite} disabled={!!busy && busy !== "rewrite"} busy={busy === "rewrite"} busyLabel="Rewriting..." label="Rewrite selection" tone="primary" className="mt-2" />
          {rewrite && (
            <div className="mt-3 space-y-2 rounded-md border border-line p-2.5">
              <p className="text-xs font-medium text-navy">Your text</p>
              <p className="whitespace-pre-wrap text-xs text-navy/70">{rewrite.sel.text}</p>
              <p className="text-xs font-medium text-navy">Suggestion</p>
              <p className="whitespace-pre-wrap text-sm text-navy">{rewrite.result.text}</p>
              {rewrite.result.changes.length > 0 && <ul className="list-disc pl-4 text-xs text-navy/70">{rewrite.result.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>}
              {rewrite.result.newNumbers.length > 0 && <p role="alert" className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">The suggestion contains numbers that are not in your text ({rewrite.result.newNumbers.join(", ")}), so it cannot be applied.</p>}
              {rewrite.result.removedCitations.length > 0 && <p role="alert" className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">The suggestion added a citation that is not in your library, so it cannot be applied.</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onMouseDown={(e) => e.preventDefault()} disabled={!rewrite.result.canApply} onClick={applyRewrite} className={primary}>Replace my text</button>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(rewrite.result.text)} className={btn}>Copy</button>
                <button type="button" onClick={() => setRewrite(null)} className={btn}>Discard</button>
              </div>
              <p className="text-xs text-navy/55">Bold, italics or links inside the passage are not kept when you replace it.</p>
            </div>
          )}
        </section>
      )}

      {current === "review" && (
        <section aria-label="Review a section">
          <Hint label="About this tool">Comments on one section, each tied to the words it is about, the way a supervisor would read it before a meeting. No scores or verdicts.</Hint>
          <div className="mt-2">{sectionPicker("ai-review-section", reviewIdx, setReviewIdx)}</div>
          <AiButton onClick={runReview} disabled={(!!busy && busy !== "review") || !sections.length} busy={busy === "review"} busyLabel="Reading..." label="Review this section" tone="primary" className="mt-2" />
          {review && (
            <div className="mt-3">
              {review.comments.length === 0 ? <p className="text-xs text-navy/65">No comments on this section.</p> : (
                <ul className="space-y-2">
                  {review.comments.map((c, i) => (
                    <li key={i} className="rounded-md border border-line p-2.5">
                      <span className="text-xs font-medium text-teal-ink">{KIND[c.kind]}</span>
                      {c.quote ? quoteBtn(c.quote) : <p className="text-xs text-navy/55">{c.quoteNotFound ? "About the section (the quoted words were not found in it)" : "About the section as a whole"}</p>}
                      <p className="mt-1 text-sm text-navy">{c.comment}</p>
                      {canComment && (
                        <button type="button" disabled={c.posted} onClick={async () => {
                          if (await postAsComment(`AI review (${KIND[c.kind].toLowerCase()}): ${c.comment}`, c.quote)) setReview((r) => r && ({ ...r, comments: r.comments.map((x, k) => (k === i ? { ...x, posted: true } : x)) }));
                        }} className={`${btn} mt-1.5`}>{c.posted ? "Posted to Comments" : "Post as a comment"}</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-navy/55">Posted comments are marked &ldquo;AI review&rdquo; and appear under your name in Comments, where everyone on the project can see them.</p>
            </div>
          )}
        </section>
      )}

      {current === "support" && (
        <section aria-label="Find support">
          <Hint label="About this tool">Select a claim (or put the cursor in its paragraph). This searches the abstracts of your saved references and the PDFs in this project, by words and by meaning, and shows only sources that bear on it, with a quote. If none do, you can search published papers too and save one before citing it.</Hint>
          <AiButton onMouseDown={(e) => e.preventDefault()} onClick={runSupport} disabled={!!busy && !(busy === "support" && !support)} busy={busy === "support" && !support} busyLabel="Searching..." label="Find support" tone="primary" className="mt-2" />
          {busy === "support" && !support && <SearchingLoader text="Searching your references and PDFs" />}
          {support && (
            <SupportResults support={support} web={web} readOnly={readOnly} busy={busy === "support"} cited={cited} savedWeb={savedWeb} saving={saving} abstracts={abstracts}
              onCite={citeAt} onSaveAndCite={(i) => void saveAndCite(i)} onSearchWeb={runWeb} onFetchAbstracts={() => void fetchAbstracts()} />
          )}
          {!readOnly && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="text-xs font-medium text-navy">Papers for a heading</p>
              <Hint label="About this search">Searches Europe PMC, OpenAlex and Semantic Scholar with the words of a heading, such as a theme or an objective. Papers already in the project and retracted papers are left out. No AI and no credits.</Hint>
              <div className="mt-1.5">{sectionPicker("ai-heading-papers", headingIdx, setHeadingIdx)}</div>
              <button type="button" onClick={() => void runHeadingSearch()} disabled={!!busy || !sections.length} className={`${btn} mt-2`}>{busy === "support" && !support ? "Searching..." : "Find papers"}</button>
              {headingPapers && (headingPapers.out.papers.length === 0 ? <p className="mt-1.5 text-xs text-navy/70">Nothing new found for this heading. Try a more specific heading.</p> : (
                <ul className="mt-2 space-y-2">
                  {headingPapers.out.papers.map((p, i) => (
                    <li key={i} className="rounded-md border border-line p-2 text-xs">
                      <span className="block text-sm text-navy">{p.title}</span>
                      <span className="block text-navy/60">{p.label}</span>
                      {p.snippet && <span className="mt-0.5 block line-clamp-2 text-navy/70">{p.snippet}</span>}
                      <button type="button" disabled={saving !== null || headingSaved.has(i)} onClick={() => void saveHeadingPaper(i)} className={`${btn} mt-1`}>{headingSaved.has(i) ? "Saved" : saving === i ? "Saving..." : "Save to references"}</button>
                    </li>
                  ))}
                </ul>
              ))}
              {headingPapers && headingPapers.out.unavailable.length > 0 && <p className="mt-1 text-xs text-navy/60">{headingPapers.out.unavailable.join(" and ")} could not be searched this time.</p>}
            </div>
          )}
        </section>
      )}

      {current === "check" && (
        <section aria-label="Check" className="space-y-4">
          <ReportingCheck studyId={studyId} manuscriptId={manuscriptId} canRun={canComment || !readOnly} canMark={!readOnly} flush={flush} otherBusy={!!busy} mode={aiMode}
            onShow={(q) => !!editor && showQuote(editor, q)} />
          <div className="border-t border-line pt-3">
            <p className="text-xs font-medium text-navy">Citations</p>
            <Hint label="About this check">A plain check, no AI: figures in your introduction or discussion that cite nothing, citations to references no longer in the project, cited references that have no abstract or PDF to check them against, and references never cited. Run it before you export or submit.</Hint>
            <button type="button" onClick={runCiteCheck} disabled={!!busy} className={`${btn} mt-1.5`}>Check citations</button>
            {citeCheck && (
              <div className="mt-2 space-y-2 text-xs">
                {citationIssueCount(citeCheck) === 0 && <p className="text-teal-ink">No citation problems found.{citeCheck.neverCited.length ? "" : " Every reference in the project is cited."}</p>}
                {citeCheck.statistics.length > 0 && (
                  <div>
                    <p className="font-medium text-navy">Figures with no citation ({citeCheck.statistics.length})</p>
                    <ul className="mt-1 space-y-1.5">
                      {citeCheck.statistics.map((x, i) => (
                        <li key={i}>
                          <button type="button" onClick={() => goTo(x.sentence)} className="block text-left text-navy hover:text-cobalt"><span className="text-navy/55">{x.section}:</span> {x.sentence.length > 160 ? `${x.sentence.slice(0, 160)}...` : x.sentence}</button>
                          {!readOnly && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => goTo(x.sentence, true)} className="text-cobalt underline">Find support</button>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {citeCheck.missing.length > 0 && (
                  <div>
                    <p className="font-medium text-red-800">Citations to references no longer in the project ({citeCheck.missing.length})</p>
                    <p className="text-navy/65">These print as (?). Cite another reference or add it back.</p>
                    <ul className="mt-1 space-y-1">{citeCheck.missing.map((x, i) => <li key={i}><button type="button" onClick={() => goTo(x.sentence)} className="text-left text-navy hover:text-cobalt">{x.sentence.length > 160 ? `${x.sentence.slice(0, 160)}...` : x.sentence}</button></li>)}</ul>
                  </div>
                )}
                {citeCheck.unverifiable.length > 0 && (
                  <div>
                    <p className="font-medium text-navy">Cited, with no abstract or PDF ({citeCheck.unverifiable.length})</p>
                    <p className="text-navy/65">Find support and drafting cannot check what these say. Fetch their abstracts or add their PDFs.</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{citeCheck.unverifiable.map((r) => <li key={r.id}>{r.title}</li>)}</ul>
                    {!readOnly && <button type="button" onClick={() => void fetchAbstracts()} disabled={abstracts.busy} className={`${btn} mt-1`}>{abstracts.busy ? "Fetching..." : "Fetch missing abstracts"}</button>}
                    {abstracts.text && <p role="status" className="mt-1">{abstracts.text}</p>}
                  </div>
                )}
                {citeCheck.neverCited.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-navy">{citeCheck.neverCited.length} reference{citeCheck.neverCited.length === 1 ? "" : "s"} in the project never cited</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-navy/75">{citeCheck.neverCited.map((r) => <li key={r.id}>{r.title}</li>)}</ul>
                  </details>
                )}
                {citeCheck.paragraphs.length > 0 && <p className="text-navy/65">{citeCheck.paragraphs.length} long paragraph{citeCheck.paragraphs.length === 1 ? "" : "s"} in literature sections cite nothing: see Outline.</p>}
              </div>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-navy">Numbers in Results</p>
            <Hint label="About this tool">Finds numbers in your Results that are not in any table of this manuscript or in the protocol. A plain comparison, no AI.</Hint>
            <button type="button" onClick={() => void runNumbers()} disabled={!!busy} className={`${btn} mt-1.5`}>Check numbers</button>
            {numbers && (numbers.length === 0 ? <p className="mt-1.5 text-xs text-navy/70">Every number in the Results was found in a table or the protocol (whole numbers up to 10 and years are not checked).</p> : (
              <ul className="mt-1.5 space-y-1.5">
                {numbers.map((n, i) => (
                  <li key={i} className="text-xs"><span className="font-medium text-amber-800">{n.number}</span> <span className="text-navy/55">in {n.section}:</span> {quoteBtn(n.excerpt)}</li>
                ))}
              </ul>
            ))}
          </div>
          {template !== "literature_review" && <div>
            <p className="text-xs font-medium text-navy">Methods against the protocol</p>
            <Hint label="About this tool">Lists where your Methods and your protocol disagree, quoting both. A change may be justified; this only points to it.</Hint>
            <div className="mt-1.5">{sectionPicker("ai-check-section", checkIdx ?? methodsIdx, setCheckIdx)}</div>
            <AiButton onClick={runConsistency} disabled={(!!busy && busy !== "check") || !sections.length} busy={busy === "check"} busyLabel="Comparing..." label="Compare with the protocol" tone="primary" className="mt-2" />
            {consistency && (
              <div className="mt-2">
                {consistency.items.length === 0 ? <p className="text-xs text-navy/70">No differences were found.</p> : (
                  <ul className="space-y-2">
                    {consistency.items.map((c, i) => (
                      <li key={i} className="rounded-md border border-line p-2.5 text-xs">
                        <span className="font-medium text-teal-ink">{KIND[c.kind]}</span>
                        <p className="mt-0.5 text-sm text-navy">{c.issue}</p>
                        {c.manuscriptQuote && <><span className="mt-1 block text-navy/55">Your Methods:</span>{quoteBtn(c.manuscriptQuote)}</>}
                        {c.protocolQuote && <><span className="mt-1 block text-navy/55">Protocol:</span><span className="block italic text-navy/70">&ldquo;{c.protocolQuote}&rdquo;</span></>}
                        {canComment && (
                          <button type="button" disabled={consistency.posted.has(i)} onClick={async () => {
                            const body = `AI check against the protocol: ${c.issue}${c.protocolQuote ? `\nProtocol: "${c.protocolQuote}"` : ""}`;
                            if (await postAsComment(body, c.manuscriptQuote)) setConsistency((s) => s && ({ ...s, posted: new Set(s.posted).add(i) }));
                          }} className={`${btn} mt-1.5`}>{consistency.posted.has(i) ? "Posted to Comments" : "Post as a comment"}</button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {consistency.dropped > 0 && <p className="mt-1.5 text-xs text-navy/55">{consistency.dropped} point{consistency.dropped === 1 ? " was" : "s were"} left out because the quoted words were not found.</p>}
              </div>
            )}
          </div>}
        </section>
      )}

      {current === "draft" && (
        <section aria-label="Draft a section">
          <Hint label="About this tool">Start with ideas: points this section could make, each drawn from this project (the protocol, abstracts of saved references, project PDFs, your reading notes and the tables in this manuscript). Keep, edit and reorder them, add your own, and the draft follows your outline. Citations are added only for saved references. The draft is a starting point to rewrite in your own words.</Hint>
          {setting?.available && setting.canChange && (
            <label className="mt-2 flex items-center gap-2 text-xs text-navy">
              <input type="checkbox" checked={setting.allowed} onChange={(e) => void toggleDrafting(e.target.checked)} />
              Allow AI drafting and suggestions on this project (owner and supervisors can change this)
            </label>
          )}
          {setting && !setting.allowed ? (
            <p className="mt-2 rounded bg-soft px-2 py-1.5 text-xs text-navy">AI drafting and suggestions are switched off for this project by its owner or supervisor.</p>
          ) : (
            <>
              <div className="mt-2 rounded-md border border-line p-2.5">
                <p className="text-xs font-medium text-navy">Next sentence from your articles</p>
                <Hint label="How to use it" className="mt-0.5">Put the cursor where you are writing and tap Suggest at the cursor (or press <kbd className="rounded border border-navy/25 px-1 font-sans">Ctrl</kbd>+<kbd className="rounded border border-navy/25 px-1 font-sans">Space</kbd>). A suggestion based on your saved references and project PDFs appears in grey, with Accept and Dismiss next to it (<kbd className="rounded border border-navy/25 px-1 font-sans">Tab</kbd> and <kbd className="rounded border border-navy/25 px-1 font-sans">Esc</kbd> on a keyboard). Accepting adds its citation too. Nothing is suggested unless one of your sources backs it.</Hint>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onSuggest} disabled={!setting} className={`${btn} mt-1.5`}>Suggest at the cursor</button>
              </div>
              <p className="mt-3 text-xs font-medium text-navy">Draft a whole section</p>
              <ol className="mt-1.5 flex items-center gap-1 text-[11px]" aria-label="Steps">
                {["Ideas", "Outline", "Draft"].map((label, i) => (
                  <li key={label} className="flex items-center gap-1" aria-current={draftStep === i + 1 ? "step" : undefined}>
                    {i > 0 && <span aria-hidden="true" className="h-px w-3 bg-navy/25" />}
                    <span className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold ${draftStep > i + 1 ? "bg-cobalt/15 text-cobalt" : draftStep === i + 1 ? "bg-cobalt text-white" : "bg-paper text-navy/50"}`}>{i + 1}</span>
                    <span className={draftStep === i + 1 ? "font-medium text-navy" : "text-navy/55"}>{label}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-2">{sectionPicker("ai-draft-section", draftIdx, (i) => { setDraftIdx(i); setPlan(null); setDraft(null); })}</div>
              <label htmlFor="ai-draft-brief" className="mt-2 block text-xs text-navy/70">What should it cover? (optional)</label>
              <textarea id="ai-draft-brief" rows={2} maxLength={1000} value={brief} onChange={(e) => setBrief(e.target.value)} className={box} placeholder="e.g. Burden of the problem in East Africa, then the gap my study fills." />
              {!plan && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <AiButton onClick={() => void runIdeas()} disabled={(!!busy && busy !== "ideas") || !sections.length || !setting} busy={busy === "ideas"} busyLabel="Finding ideas..." label="Get ideas for this section" tone="primary" />
                  <button type="button" onClick={() => void runDraft(false)} disabled={!!busy || !sections.length || !setting} className="text-xs text-navy/70 underline hover:text-cobalt disabled:opacity-50">{busy === "draft" ? "Drafting..." : "or draft straight away"}</button>
                </div>
              )}
              {plan && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-medium text-navy">Outline for {plan.title}</p>
                    <button type="button" onClick={() => void runIdeas()} disabled={!!busy} className="text-xs text-cobalt underline disabled:opacity-50">{busy === "ideas" ? "Finding..." : "New ideas"}</button>
                  </div>
                  <p className="text-[11px] text-navy/60">From {materialLine(plan.material) || "your project"}. Tick the points to keep, edit them, and put them in the order the section should run.</p>
                  <OutlineEditor points={plan.points} onChange={(points) => setPlan((p) => (p ? { ...p, points } : p))} missing={plan.missing} />
                  <div className="flex flex-wrap items-center gap-2">
                    <AiButton onClick={() => void runDraft(true)} disabled={(!!busy && busy !== "draft") || !chosen.length} busy={busy === "draft"} busyLabel="Drafting..." label={`Draft from ${chosen.length} point${chosen.length === 1 ? "" : "s"}`} tone="primary" />
                    <button type="button" onClick={() => { setPlan(null); setDraft(null); }} className={btn}>Start over</button>
                  </div>
                </div>
              )}
            </>
          )}
          {draft && (
            <div className="mt-3 space-y-2 rounded-md border border-line p-2.5">
              <p className="text-xs text-navy/60">
                Drafted {plan ? "from your outline, using" : "from"} {materialLine(draft.out.material)}.
                {draft.out.material.withoutAbstract > 0 && ` ${draft.out.material.withoutAbstract} saved reference${draft.out.material.withoutAbstract === 1 ? " has" : "s have"} no abstract and could not be used.`}
              </p>
              {(() => {
                // Cited sentences are numbered so each can be matched with the words in its source that back it.
                let n = 0;
                const numbered = draft.out.draft.paragraphs.map((p) => p.map((s) => ({ s, n: s.refIds.length && !s.flags.length ? ++n : 0 })));
                const cited = numbered.flat().filter((x) => x.n);
                return (
                  <>
                    {numbered.map((p, i) => (
                      <p key={i} className="text-sm text-navy">
                        {p.map(({ s, n: num }, k) => (
                          <span key={k} title={s.flags.join(" ") || s.sourceLabels.join("; ")} className={s.flags.length ? "bg-amber-100 text-amber-900 line-through decoration-amber-700/60" : ""}>
                            {s.text}{num > 0 && <sup className="text-cobalt"> [{num}]</sup>}{" "}
                          </span>
                        ))}
                      </p>
                    ))}
                    {cited.length > 0 && (
                      <details className="rounded bg-paper px-2 py-1.5 text-xs text-navy/80">
                        <summary className="cursor-pointer font-medium text-navy">Why each citation is there ({cited.length})</summary>
                        <ol className="mt-1 space-y-1.5">
                          {cited.map(({ s, n: num }) => (
                            <li key={num}>
                              <span className="font-medium text-cobalt">[{num}]</span>{" "}
                              {(s.evidence ?? []).map((e, j) => (
                                <span key={j} className="block">
                                  <span className="text-navy">{e.label}{s.locators?.[e.refId] ? ` (cited as page ${s.locators[e.refId]})` : ""}:</span>{" "}
                                  {e.quote ? <span className="italic">&ldquo;{e.quote}&rdquo;</span> : <span className="text-amber-800">no supporting words were found in this source. Check this citation before keeping it.</span>}
                                </span>
                              ))}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </>
                );
              })()}
              {draft.out.draft.paragraphs.some((p) => p.some((s) => s.flags.length)) && (
                <div role="alert" className="rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                  <p className="font-medium">Struck-through sentences will not be inserted:</p>
                  <ul className="list-disc pl-4">{draft.out.draft.paragraphs.flat().filter((s) => s.flags.length).map((s, i) => <li key={i}>{s.flags.join(" ")}</li>)}</ul>
                </div>
              )}
              {draft.out.draft.gaps.length > 0 && (
                <div className="text-xs text-navy/75"><p className="font-medium">Not covered by your material:</p><ul className="list-disc pl-4">{draft.out.draft.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></div>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" onMouseDown={(e) => e.preventDefault()} disabled={!draftToNodes(draft.out.draft).length} onClick={() => void insertDraft()} className={primary}>Insert at the cursor</button>
                <button type="button" onClick={() => setDraft(null)} className={btn}>Discard</button>
              </div>
              <p className="text-xs text-navy/55">A version of your manuscript is saved in History first, so you can go back.</p>
            </div>
          )}
        </section>
      )}

      <AiError message={error} />
      {note && <div className="flex flex-wrap items-center gap-2"><AiLabel note="Written by AI and checked against your own text, references and PDFs. You decide what goes into your manuscript." /><p role="status" className="text-xs text-navy/60">{note}</p></div>}
    </div>
  );
}

/** Find support results: sources in the project, then (when asked) papers found in public databases, which are saved before citing. */
export function SupportResults({ support, web, readOnly, busy, cited, savedWeb, saving, abstracts, onCite, onSaveAndCite, onSearchWeb, onFetchAbstracts }: {
  support: { claim: string; out: SupportOutcome }; web: WebSupportOutcome | null; readOnly: boolean; busy: boolean;
  cited: Set<string>; savedWeb: Map<number, string>; saving: number | null; abstracts: { busy: boolean; text: string | null };
  onCite: (refId: string, locator?: string) => void; onSaveAndCite: (i: number) => void; onSearchWeb: () => void; onFetchAbstracts: () => void;
}) {
  return (
    <div className="mt-3">
      <p className="text-xs text-navy/60">For: &ldquo;{support.claim.length > 160 ? `${support.claim.slice(0, 160)}...` : support.claim}&rdquo;</p>
      {support.out.matches.length === 0 ? (
        <p className="mt-1 text-xs text-navy/70">{support.out.searched.references + support.out.searched.passages === 0 ? "Nothing in your saved references or project PDFs mentions this." : "None of your saved sources supports or contradicts this."}</p>
      ) : (
        <ul className="mt-1.5 space-y-2">
          {support.out.matches.map((m, i) => (
            <li key={i} className="rounded-md border border-line p-2.5 text-xs">
              <span className={`font-medium ${m.relation === "contradicts" ? "text-red-700" : m.relation === "partly" ? "text-amber-800" : "text-teal-ink"}`}>{RELATION[m.relation]}</span>
              <span className="block text-navy">{m.label}</span>
              <span className="mt-1 block italic text-navy/80">&ldquo;{m.quote}&rdquo;</span>
              {m.note && <span className="mt-1 block text-navy/70">{m.note}</span>}
              <span className="mt-1.5 flex flex-wrap gap-2">
                {m.refId && !readOnly && <button type="button" disabled={cited.has(m.refId)} onMouseDown={(e) => e.preventDefault()} onClick={() => onCite(m.refId!, m.locator)} className={btn}>{cited.has(m.refId) ? "Cited" : m.locator ? `Cite with page ${m.locator}` : "Cite in the sentence"}</button>}
                {!m.refId && <span className="text-navy/55">This PDF is not linked to a saved reference, so it cannot be cited yet.</span>}
                {m.documentId && <a href={`/library/${m.documentId}${m.page ? `?page=${m.page}` : ""}`} target="_blank" rel="noopener" className="text-cobalt underline">Open the PDF</a>}
              </span>
              {m.refId && m.page && !m.locator && <span className="mt-1 block text-navy/55">The quote is on PDF page {m.page}. Its printed page number could not be worked out; add it in the citation if you need one.</span>}
            </li>
          ))}
        </ul>
      )}
      {support.out.withoutAbstract > 0 && (
        <div className="mt-2 rounded bg-soft px-2 py-1.5 text-xs text-navy/80">
          <p>{support.out.withoutAbstract} saved reference{support.out.withoutAbstract === 1 ? " has" : "s have"} no abstract, so {support.out.withoutAbstract === 1 ? "it was" : "they were"} not searched.</p>
          {!readOnly && <button type="button" onClick={onFetchAbstracts} disabled={abstracts.busy} className={`${btn} mt-1`}>{abstracts.busy ? "Fetching..." : "Fetch missing abstracts"}</button>}
          {abstracts.text && <p role="status" className="mt-1">{abstracts.text}</p>}
        </div>
      )}
      <div className="mt-3 border-t border-line pt-2">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onSearchWeb} disabled={busy} aria-busy={busy} className={`${busy ? busyLook(btn) : btn} inline-flex items-center gap-1.5`}>{busy ? <><ButtonLogo size={14} />Searching published papers...</> : "Search published papers"}</button>
        <Hint label="What this searches" className="mt-1">Europe PMC (which includes PubMed), OpenAlex and Semantic Scholar. Abstracts of the papers found are checked against your claim. A paper is cited only after you save it to the project; its record is fetched again from the database when saved.</Hint>
        {busy && !web && <SearchingLoader text="Searching published papers" />}
      </div>
      {web && (
        <div className="mt-2">
          <p className="text-xs text-navy/60">Searched for: {web.terms.join(", ")}. {web.checked} paper{web.checked === 1 ? "" : "s"} checked{web.alreadySaved ? `; ${web.alreadySaved} already in your references were skipped` : ""}{web.retracted ? `; ${web.retracted} retracted left out` : ""}.{web.unavailable.length ? ` ${web.unavailable.join(" and ")} could not be searched this time.` : ""}</p>
          {web.matches.length === 0 ? (
            <p className="mt-1 text-xs text-navy/70">None of the papers found supports or contradicts this. Try a more specific claim, or search in Find papers.</p>
          ) : (
            <ul className="mt-1.5 space-y-2">
              {web.matches.map((m, i) => (
                <li key={i} className="rounded-md border border-dashed border-navy/25 p-2.5 text-xs">
                  <span className={`font-medium ${m.relation === "contradicts" ? "text-red-700" : m.relation === "partly" ? "text-amber-800" : "text-teal-ink"}`}>{RELATION[m.relation]}</span>
                  <span className="ml-1.5 rounded bg-navy/5 px-1 text-[10px] text-navy/60">Not saved yet</span>
                  <span className="block text-navy">{m.label}</span>
                  <span className="mt-1 block italic text-navy/80">&ldquo;{m.quote}&rdquo;</span>
                  {m.note && <span className="mt-1 block text-navy/70">{m.note}</span>}
                  <span className="mt-1.5 flex flex-wrap gap-2">
                    {!readOnly && m.work && <button type="button" disabled={saving !== null || savedWeb.has(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => onSaveAndCite(i)} className={btn}>{savedWeb.has(i) ? "Saved and cited" : saving === i ? "Saving..." : "Save and cite"}</button>}
                    {m.work?.url && <a href={m.work.url} target="_blank" rel="noopener noreferrer" className="text-cobalt underline">Open the paper</a>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The animated ToProt logo with a short caption, shown under a search button while the search runs. */
function SearchingLoader({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 py-6">
      <LogoLoader size={36} label={text} />
      <p aria-hidden="true" className="type-caption">{text}</p>
    </div>
  );
}
