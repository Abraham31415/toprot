"use client";

import type { Editor } from "@tiptap/react";
import { listChanges, resolveChanges, type Change } from "./track-changes";

// Suggested changes, in the Comments tab: who changed what, with Accept and Reject for each, or for all at once. Tapping a change
// selects it in the text.

const snippet = (t: string) => (t.length > 80 ? `${t.slice(0, 80)}…` : t);
const when = (at: string | null) => (at ? new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export function ChangesPanel({ editor, canResolve, tick }: { editor: Editor | null; canResolve: boolean; tick: number }) {
  void tick; // re-read on every edit
  if (!editor) return null;
  const changes = listChanges(editor.state.doc);
  if (!changes.length) return null;
  const resolve = (d: "accept" | "reject", c?: Change) => { editor.view.dispatch(resolveChanges(editor.state, d, c)); editor.commands.focus(); };
  const show = (c: Change) => editor.chain().focus().setTextSelection({ from: c.from, to: c.to }).scrollIntoView().run();
  return (
    <section aria-label="Suggested changes" className="mb-4 rounded-md border border-line p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-medium text-navy">Suggested changes ({changes.length})</p>
        {canResolve && (
          <span className="ml-auto flex gap-2 text-xs">
            <button type="button" onClick={() => resolve("accept")} className="text-cobalt underline">Accept all</button>
            <button type="button" onClick={() => resolve("reject")} className="text-navy/70 underline">Reject all</button>
          </span>
        )}
      </div>
      <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
        {changes.map((c, i) => (
          <li key={`${c.from}-${i}`} className="rounded border border-line/70 p-2 text-xs">
            <button type="button" onClick={() => show(c)} className="block w-full text-left">
              <span className="text-navy/60">{c.name} {c.kind === "insertion" ? "added" : "deleted"}{c.at ? ` · ${when(c.at)}` : ""}</span>
              <span className={`mt-0.5 block ${c.kind === "insertion" ? "tc-ins" : "tc-del"}`}>{snippet(c.text)}</span>
            </button>
            {canResolve && (
              <span className="mt-1 flex gap-3">
                <button type="button" onClick={() => resolve("accept", c)} className="font-medium text-cobalt underline">Accept</button>
                <button type="button" onClick={() => resolve("reject", c)} className="text-navy/70 underline">Reject</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
