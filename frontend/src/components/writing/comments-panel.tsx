"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import type { Editor } from "@tiptap/react";
import { listManuscriptThreads, postComment, setThreadResolved } from "@/app/studies/[id]/review/actions";
import type { ManuscriptThread } from "@/lib/collab/review";
import type { Anchor } from "@/lib/writing/anchors";
import { locateThreads, setCommentState } from "./comment-highlights";
import { Hint } from "@/components/ds/hint";

const box = "w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const quote = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n)}...` : s);

export type CommentDraft = { anchor: Anchor | null };

/**
 * Comment threads on this manuscript: comments on a selected passage (highlighted in the text) and general comments. They are
 * the same threads as on the Review page, so supervisors, the student and editors all see one conversation.
 */
export function CommentsPanel({ studyId, manuscriptId, editor, canComment, draft, onDraftDone, active, setActive, docTick }: {
  studyId: string; manuscriptId: string; editor: Editor | null; canComment: boolean;
  draft: CommentDraft | null; onDraftDone: () => void; active: string | null; setActive: (id: string | null) => void;
  /** Changes when the text settles after an edit, so "the text has changed" notes stay current. */
  docTick: number;
}) {
  const [threads, setThreads] = useState<ManuscriptThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const r = await listManuscriptThreads(studyId, manuscriptId);
    if (r.threads) { setThreads(r.threads); setError(null); }
    else setError(r.error?.includes("function") || r.error?.includes("schema") ? "Comments on passages are not available yet: the database update that adds them has not been applied." : r.error ?? "Could not load comments.");
  }, [studyId, manuscriptId]);

  useEffect(() => {
    let live = true;
    const go = () => { if (live) void load(); };
    go();
    window.addEventListener("focus", go);
    return () => { live = false; window.removeEventListener("focus", go); };
  }, [load]);

  // Tell the editor which passages to highlight.
  useEffect(() => {
    if (!editor || !threads) return;
    setCommentState(editor.view, { threads: threads.filter((t) => t.anchor).map((t) => ({ id: t.id, anchor: t.anchor!, resolved: t.status === "resolved" })) });
  }, [editor, threads]);
  useEffect(() => {
    if (!editor) return;
    setCommentState(editor.view, { active });
    if (active) requestAnimationFrame(() => document.querySelector(`[data-thread-id="${active}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [editor, active]);
  useEffect(() => { if (editor && docTick) setCommentState(editor.view, {}); }, [editor, docTick]);

  const located = useMemo(() => {
    void docTick; // recompute when the text settles
    return editor && threads ? locateThreads(editor.state.doc, threads) : new Map<string, [number, number] | null>();
  }, [editor, threads, docTick]);

  const run = (f: () => Promise<{ error?: string }>, after?: () => void) => start(async () => {
    const r = await f();
    if (r.error) { setError(r.error); return; }
    setError(null); after?.(); await load();
  });

  const post = () => {
    const text = body.trim();
    if (!text || !draft) return;
    run(() => postComment(studyId, `manuscript:${manuscriptId}`, text, null, draft.anchor), () => { setBody(""); onDraftDone(); });
  };

  const open = (threads ?? []).filter((t) => t.status === "open");
  const resolved = (threads ?? []).filter((t) => t.status === "resolved");

  // A render function, not a component, so typing a reply does not remount the thread and lose focus.
  const renderThread = (t: ManuscriptThread) => {
    const missing = t.anchor && located.get(t.id) === null;
    return (
      <li key={t.id} className={`rounded-md border p-2.5 ${t.id === active ? "border-cobalt bg-soft/40" : "border-line bg-white"}`}>
        {t.anchor ? (
          <button type="button" onClick={() => setActive(t.id === active ? null : t.id)} disabled={!!missing} className="block w-full text-left text-xs italic text-navy/70 hover:text-cobalt disabled:hover:text-navy/70">
            &ldquo;{quote(t.anchor.exact)}&rdquo;
          </button>
        ) : <p className="text-xs text-navy/60">On the whole manuscript</p>}
        {missing && <p className="mt-0.5 text-xs text-amber-800">The text this comment was on has changed.</p>}
        <ul className="mt-1.5 space-y-1.5">
          {t.comments.map((c) => (
            <li key={c.id} className="text-sm"><span className="font-medium text-navy">{c.author ?? "Former member"}</span> <span className="text-xs text-navy/55">{when(c.at)}</span><p className="whitespace-pre-wrap text-navy/90">{c.body}</p></li>
          ))}
        </ul>
        {canComment && (
          <div className="mt-2 space-y-1.5">
            {t.status === "open" && (
              <>
                <label htmlFor={`reply-${t.id}`} className="sr-only">Reply</label>
                <textarea id={`reply-${t.id}`} rows={2} maxLength={4000} className={box} placeholder="Reply" value={replies[t.id] ?? ""} onChange={(e) => setReplies((r) => ({ ...r, [t.id]: e.target.value }))} />
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {t.status === "open" && <button type="button" disabled={pending || !(replies[t.id] ?? "").trim()} onClick={() => run(() => postComment(studyId, `manuscript:${manuscriptId}`, replies[t.id], t.id), () => setReplies((r) => ({ ...r, [t.id]: "" })))} className="rounded-md bg-cobalt px-2.5 py-1 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">Reply</button>}
              <button type="button" disabled={pending} onClick={() => run(() => setThreadResolved(studyId, t.id, t.status === "open"), () => { if (t.id === active) setActive(null); })} className="rounded-md border border-navy/25 px-2.5 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50">{t.status === "open" ? "Resolve" : "Reopen"}</button>
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div>
      {error && <p role="alert" className="mb-2 rounded bg-red-50 px-2 py-1.5 text-xs text-red-800">{error}</p>}
      {canComment && draft && (
        <form className="mb-3 rounded-md border border-cobalt bg-white p-2.5" onSubmit={(e) => { e.preventDefault(); post(); }}>
          <p className="text-xs font-medium text-navy">{draft.anchor ? "Comment on:" : "Comment on the whole manuscript"}</p>
          {draft.anchor && <p className="mt-0.5 text-xs italic text-navy/70">&ldquo;{quote(draft.anchor.exact, 240)}&rdquo;</p>}
          <label htmlFor="new-comment" className="sr-only">Your comment</label>
          <textarea id="new-comment" autoFocus rows={3} maxLength={4000} className={`${box} mt-1.5`} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Your comment" />
          <div className="mt-1.5 flex gap-2">
            <button type="submit" disabled={pending || !body.trim()} className="rounded-md bg-cobalt px-3 py-1 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{pending ? "Posting..." : "Post"}</button>
            <button type="button" onClick={() => { setBody(""); onDraftDone(); }} className="rounded-md border border-navy/25 px-3 py-1 text-xs text-navy">Cancel</button>
          </div>
        </form>
      )}
      {canComment && !draft && <Hint label="How to comment" className="mb-2">Select words in the text, then choose Comment. Everyone on the project sees comments here and on the Review page.</Hint>}
      {!canComment && <p className="mb-2 text-xs text-navy/65">You can read comments. Owners, editors and supervisors can add them.</p>}
      {threads === null && !error && <p role="status" className="text-xs text-navy/60">Loading comments...</p>}
      {threads && threads.length === 0 && <p className="text-xs text-navy/60">No comments on this manuscript yet.</p>}
      {open.length > 0 && <ul className="space-y-2">{open.map(renderThread)}</ul>}
      {resolved.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-navy/65">{resolved.length} resolved</summary>
          <ul className="mt-2 space-y-2">{resolved.map(renderThread)}</ul>
        </details>
      )}
    </div>
  );
}
