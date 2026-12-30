"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Editor } from "@tiptap/react";
import type { DocNode } from "@/lib/writing/doc";
import { fieldsForDesign } from "@/lib/protocol/design-details";
import { DESIGN_BLOCKS, PROTOCOL_BLOCKS, blockLabel, buildBlockContent, contentText, protocolBlockNode, textHash, type ProtocolBlockId, type ProtocolSnapshot } from "@/lib/writing/protocol-blocks";
import { getProtocolSnapshot } from "@/app/studies/[id]/writing/actions";
import { currentFramework } from "@/lib/writing/protocol-blocks";
import { canvasSize } from "@/lib/protocol/framework";
import { frameworkPng } from "@/lib/protocol/framework-image";
import { createClient } from "@/lib/supabase/client";

/** The alt text Build gives the conceptual framework's picture (lib/writing/protocol-document.ts), by which it is found again. */
const FRAMEWORK_ALT = "Conceptual framework diagram";

/** Picks a part of the protocol and places it, linked, at the cursor. */
export function ProtocolBlockDialog({ studyId, editor, onClose, onMessage }: { studyId: string; editor: Editor; onClose: () => void; onMessage: (m: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [snap, setSnap] = useState<ProtocolSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    let live = true;
    getProtocolSnapshot(studyId).then((r) => { if (!live) return; if (r.snapshot) setSnap(r.snapshot); else setError(r.error ?? "Could not load the protocol."); });
    return () => { live = false; };
  }, [studyId]);

  // The common blocks, then the design-specific ones this study's design uses.
  const previews = useMemo(() => {
    if (!snap) return [];
    const topics = new Set<string>(fieldsForDesign(snap.study_design).map((f) => f.topic));
    const blocks: { id: ProtocolBlockId; label: string }[] = [...PROTOCOL_BLOCKS, ...DESIGN_BLOCKS.filter((b) => topics.has(b.id))];
    return blocks.map((b) => ({ ...b, text: contentText(buildBlockContent(b.id, snap)) }));
  }, [snap]);

  function insert(id: ProtocolBlockId) {
    if (!snap) return;
    const node = protocolBlockNode(id, snap);
    if (!node) return;
    editor.chain().focus().insertContent(node).run();
    onMessage(`Placed "${blockLabel(id)}" from protocol version ${snap.version}. It stays linked: use Update from protocol after you change the protocol.`);
    onClose();
  }

  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} aria-labelledby="pb-title" className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-lg border border-line p-0 shadow-xl backdrop:bg-navy/40">
      <div className="p-5">
        <h2 id="pb-title" className="text-base font-semibold text-navy">Insert from protocol</h2>
        <p className="mt-1 text-sm text-navy/65">Choose a part to place. You can edit the text after placing it.</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error} {error.includes("Protocol tab") && <Link href={`/studies/${studyId}/protocol`} className="text-cobalt underline">Open the protocol</Link>}</p>}
        {!snap && !error && <p role="status" className="mt-4 text-sm text-navy/60">Loading the protocol...</p>}
        {snap && <p className="mt-2 text-xs text-navy/60">Protocol version {snap.version}.</p>}
        <ul className="mt-3 max-h-[55vh] divide-y divide-line overflow-y-auto rounded-md border border-line">
          {previews.map((b) => (
            <li key={b.id} className="flex items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-navy">{b.label}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-navy/65">{b.text || "Not filled in the protocol yet."}</p>
              </div>
              <button type="button" disabled={!b.text} onClick={() => insert(b.id)} className="shrink-0 rounded-md border border-navy/25 px-3 py-1 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-40">Insert</button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className="rounded-md border border-navy/25 px-3 py-1.5 text-sm text-navy hover:border-cobalt">Close</button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * Rewords every protocol block from the current protocol. A block edited in the manuscript is only replaced if the user agrees,
 * so their own wording is never lost without asking. The conceptual framework's picture, where Build placed one, is drawn again from
 * the current framework (`figure` gives where to store it). Returns a summary for the user.
 */
export async function updateProtocolBlocks(studyId: string, editor: Editor, confirmReplaceEdited: (n: number) => boolean, figure?: { userId: string; manuscriptId: string }): Promise<string> {
  const found: { pos: number; field: ProtocolBlockId; edited: boolean }[] = [];
  let hasFramework = false;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "protocolBlock") {
      const content = (node.toJSON().content ?? []) as DocNode[];
      found.push({ pos, field: node.attrs.field as ProtocolBlockId, edited: textHash(contentText(content)) !== node.attrs.hash });
      return false;
    }
    if (node.type.name === "figure" && node.attrs.alt === FRAMEWORK_ALT) hasFramework = true;
    return true;
  });
  if (!found.length && !(hasFramework && figure)) return "This manuscript has no protocol blocks. Use Insert from protocol to place one.";
  const r = await getProtocolSnapshot(studyId);
  if (!r.snapshot) return r.error ?? "Could not load the protocol.";
  const picture = hasFramework && figure ? await redrawFramework(editor, currentFramework(r.snapshot), figure) : null;
  if (!found.length) return picture ?? "";
  const editedCount = found.filter((f) => f.edited).length;
  const replaceEdited = editedCount > 0 && confirmReplaceEdited(editedCount);
  let tr = editor.state.tr, updated = 0, keptEdited = 0, empty = 0, moved = 0;
  for (let k = found.length - 1; k >= 0; k--) {
    const f = found[k];
    if (f.edited && !replaceEdited) { keptEdited++; continue; }
    const json = protocolBlockNode(f.field, r.snapshot);
    if (!json) { empty++; continue; }
    // The manuscript may have changed while the protocol loaded: only replace the block if it is still where it was.
    const now = tr.doc.nodeAt(f.pos);
    if (!now || now.type.name !== "protocolBlock" || now.attrs.field !== f.field) { moved++; continue; }
    tr = tr.replaceWith(f.pos, f.pos + now.nodeSize, editor.schema.nodeFromJSON(json));
    updated++;
  }
  if (updated) editor.view.dispatch(tr);
  const parts = [`${updated} protocol block${updated === 1 ? "" : "s"} updated from protocol version ${r.snapshot.version}`];
  if (keptEdited) parts.push(`${keptEdited} you had edited ${keptEdited === 1 ? "was" : "were"} left as ${keptEdited === 1 ? "it is" : "they are"}`);
  if (empty) parts.push(`${empty} left unchanged because that part of the protocol is now empty`);
  if (moved) parts.push(`${moved} left unchanged because the manuscript changed while updating (update again)`);
  return parts.join("; ") + "." + (picture ? ` ${picture}` : "");
}

/** Draws the conceptual framework's picture again, stores it in the manuscript's folder and puts it in place of the old one. */
async function redrawFramework(editor: Editor, fw: ReturnType<typeof currentFramework>, figure: { userId: string; manuscriptId: string }): Promise<string> {
  if (!fw.boxes.length) return "The conceptual framework is empty now, so its picture was left as it is.";
  const blob = await frameworkPng(fw);
  if (!blob) return "The conceptual framework's picture could not be drawn, so it was left as it is.";
  const path = `${figure.userId}/${figure.manuscriptId}/${crypto.randomUUID()}.png`;
  const { error } = await createClient().storage.from("manuscript-figures").upload(path, blob, { contentType: "image/png", upsert: false });
  if (error) return "The conceptual framework's new picture could not be stored, so the old one was left as it is.";
  const size = canvasSize(fw);
  let tr = editor.state.tr, n = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "figure" && node.attrs.alt === FRAMEWORK_ALT) { tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, path, width: size.width, height: size.height }); n++; }
    return true;
  });
  if (n) editor.view.dispatch(tr);
  return n ? "The conceptual framework's picture was drawn again." : "";
}
