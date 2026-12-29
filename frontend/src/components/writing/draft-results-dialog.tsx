"use client";

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import { AiButton, AiError, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import type { Doc, DocNode } from "@/lib/writing/doc";
import { textParagraphs } from "@/lib/writing/send-to-writing";
import { objectiveInsertIndex } from "@/lib/writing/results-fill";
import { resultsByObjective, type ObjectiveResults } from "@/app/studies/[id]/writing/actions";
import { draftObjectiveResults, fixFlaggedNumbers, type AnalystAnswer } from "@/app/studies/[id]/data/ai-actions";
import { SKIP_TRACKING } from "./track-changes";

// Results text, drafted by AI for each objective from the saved results linked to it (the Data Studio analyst's objective draft:
// only the computed output is sent, and every number in the reply is checked against it). The draft goes in as an AI draft block at
// the end of the objective's section, and stays one until the writer accepts it.

const newKey = () => crypto.randomUUID();

/** The AI draft block for an answer. */
export function aiDraftNode(answer: AnalystAnswer, objective: string | null): DocNode {
  const paras = textParagraphs(answer.text);
  return {
    type: "aiDraft",
    attrs: { objective, analyses: answer.analyses.map((a) => a.id).slice(0, 6), untraced: answer.untraced.slice(0, 20), outdated: false },
    content: (paras.length ? paras : [""]).map((t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] })),
  };
}

/** Puts a draft at the end of its objective's section, or at the cursor when the document has no such section. */
function placeDraft(editor: Editor, node: DocNode, label: string, description: string): boolean {
  const index = objectiveInsertIndex(editor.getJSON() as Doc, label, description);
  const pm = editor.schema.nodeFromJSON(node);
  if (index === null) { editor.chain().focus().insertContent(node).run(); return false; }
  let pos = 0;
  for (let k = 0; k < index && k < editor.state.doc.childCount; k++) pos += editor.state.doc.child(k).nodeSize;
  editor.view.dispatch(editor.state.tr.insert(pos, pm).setMeta(SKIP_TRACKING, true).scrollIntoView());
  return true;
}

export function DraftResultsDialog({ studyId, editor, onClose, onMessage }: { studyId: string; editor: Editor; onClose: () => void; onMessage: (m: string) => void }) {
  const [data, setData] = useState<ObjectiveResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<AiMode>("standard");
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    resultsByObjective(studyId).then((r) => { if (!live) return; if ("error" in r) setError(r.error); else setData(r); });
    return () => { live = false; };
  }, [studyId]);

  const objectives = (data?.objectives ?? []).map((o) => ({ ...o, results: data!.analyses.filter((a) => a.objectiveRef === o.ref).length })).filter((o) => o.results > 0);

  async function draft(o: (typeof objectives)[number]) {
    setBusy(o.ref); setError(null);
    const r = await draftObjectiveResults(studyId, o.ref, newKey(), mode);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    const inSection = placeDraft(editor, aiDraftNode(r.data, o.ref), o.label, o.description);
    setDone((d) => new Set(d).add(o.ref));
    onMessage(`Drafted the results text for ${o.label}${inSection ? " at the end of its section" : " at the cursor"}. Read it, then choose Accept.${r.data.untraced.length ? ` ${r.data.untraced.length} number${r.data.untraced.length === 1 ? " was" : "s were"} not found in the results and ${r.data.untraced.length === 1 ? "is" : "are"} marked.` : ""}`);
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="dr-title" className="fixed inset-0 z-50 flex items-start justify-center bg-navy/30 p-2 pt-16 sm:p-4 sm:pt-20">
      <div className="max-h-[75vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-4 shadow-xl sm:p-5">
        <div className="flex items-center justify-between">
          <h2 id="dr-title" className="text-base font-semibold text-navy">Draft results text</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-navy/60 hover:text-navy"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-2"><AiModeSwitch value={mode} onChange={setMode} disabled={!!busy} /></div>
        <AiError message={error} className="mt-3" />
        {!data && !error && <p className="mt-4 text-sm text-navy/60" role="status">Loading...</p>}
        {data && !objectives.length && <p className="mt-4 text-sm text-navy/60">No saved results are linked to an objective yet. In Data Studio, choose which objective each result answers.</p>}
        <ul className="mt-3 divide-y divide-line">
          {objectives.map((o) => (
            <li key={o.ref} className="flex flex-wrap items-start justify-between gap-2 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-navy">{o.label}</span>
                <span className="block text-xs text-navy/70">{o.description}</span>
                <span className="block text-xs text-navy/55">{o.results} result{o.results === 1 ? "" : "s"}{done.has(o.ref) ? " · drafted" : ""}</span>
              </span>
              <AiButton label={done.has(o.ref) ? "Draft again" : "Draft"} busyLabel="Drafting..." busy={busy === o.ref} disabled={!!busy} onClick={() => void draft(o)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** "Fix the numbers" on a draft: rewritten so its numbers match the results it came from, checked again. Returns a message. */
export async function fixDraftNumbers(studyId: string, editor: Editor, pos: number): Promise<string> {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "aiDraft") return "That draft is no longer there.";
  const text: string[] = [];
  node.forEach((p) => text.push(p.textContent));
  const analyses = (node.attrs.analyses as string[]) ?? [];
  if (!analyses.length) return "This draft does not say which results it came from. Remove it and draft it again.";
  const r = await fixFlaggedNumbers(studyId, analyses, (node.attrs.objective as string | null) ?? null, text.join("\n\n"), newKey(), "standard");
  if (!r.ok) return r.error;
  const now = editor.state.doc.nodeAt(pos);
  if (!now || now.type.name !== "aiDraft") return "The manuscript changed while the numbers were fixed. Try again.";
  const fresh = editor.schema.nodeFromJSON({ ...aiDraftNode(r.data, (node.attrs.objective as string | null) ?? null), attrs: { ...now.attrs, untraced: r.data.untraced.slice(0, 20) } });
  editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + now.nodeSize, fresh).setMeta(SKIP_TRACKING, true));
  return r.data.untraced.length ? `Rewritten. ${r.data.untraced.length} number${r.data.untraced.length === 1 ? " is" : "s are"} still not found in the results: check ${r.data.untraced.length === 1 ? "it" : "them"} by hand.` : "Rewritten. Every number is now found in the results.";
}
