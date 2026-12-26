"use client";

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { linkedTableNode } from "@/lib/writing/linked-table";
import { getReviewTable } from "@/app/studies/[id]/certainty/actions";
import { getReviewFigure, listReviewFigures, type ReviewFigureId } from "@/app/studies/[id]/writing/review-actions";
import { REVIEW_TABLES, type ReviewTable, type ReviewTableId } from "@/lib/review/report-data-ids";

// The review's report tables and figures in a manuscript: placed from the review as it is now and refreshed by "Update linked tables and
// figures", so nothing is copied by hand. Tables become ordinary tables that remember which review table they are; figures are drawn
// to PNG and stored like other manuscript figures.

const text = (v: string | number | null) => (v === null ? "" : String(v));

/** The manuscript table for a review table. */
export function reviewTableNode(t: ReviewTable, id: ReviewTableId) {
  const node = linkedTableNode(t, { analysisId: "", tableIndex: 0 }, text);
  return { ...node, attrs: { linkedReview: id } };
}

async function svgToPng(svg: string): Promise<{ blob: Blob; width: number; height: number }> {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) ?? /width="([\d.]+)"[^>]*height="([\d.]+)"/.exec(svg);
  const width = Math.round(Number(m?.[1]) || 800), height = Math.round(Number(m?.[2]) || 600);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("The figure could not be drawn.")); img.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = width * 2; canvas.height = height * 2;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("The figure could not be drawn."))), "image/png"));
    return { blob, width, height };
  } finally { URL.revokeObjectURL(url); }
}

/** Draws one review figure and stores it with the manuscript's figures. */
export async function drawReviewFigure(studyId: string, id: ReviewFigureId, userId: string, manuscriptId: string): Promise<{ path: string; width: number; height: number; title: string }> {
  const r = await getReviewFigure(studyId, id);
  if (!r.svg) throw new Error(r.error ?? "The figure could not be drawn.");
  const png = await svgToPng(r.svg);
  const path = `${userId}/${manuscriptId}/${crypto.randomUUID()}.png`;
  const { error } = await createClient().storage.from("manuscript-figures").upload(path, png.blob, { contentType: "image/png", upsert: false });
  if (error) throw new Error(/security|policy|exceed|size/i.test(error.message) ? "Could not store the figure: you may have reached the 50 MB figure limit." : "Could not store the figure. Try again.");
  // Shown at most 600 wide in the manuscript, keeping its shape.
  const w = Math.min(600, png.width);
  return { path, width: w, height: Math.round((png.height * w) / png.width), title: r.title ?? "" };
}

export function ReviewInsertDialog({ studyId, userId, manuscriptId, editor, onClose, onMessage }: {
  studyId: string; userId: string; manuscriptId: string; editor: Editor; onClose: () => void; onMessage: (m: string) => void;
}) {
  const [figures, setFigures] = useState<{ id: ReviewFigureId; label: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    listReviewFigures(studyId).then((r) => { if (live) { if (r.error) setError(r.error); setFigures(r.figures ?? []); } });
    return () => { live = false; };
  }, [studyId]);

  async function insertTable(id: ReviewTableId) {
    setBusy(true); setError(null);
    const r = await getReviewTable(studyId, id);
    setBusy(false);
    if (!r.table) { setError(r.error ?? "Could not build that table."); return; }
    editor.chain().focus().insertContent([
      { type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: r.table.title }] },
      reviewTableNode(r.table, id),
      ...(r.table.notes?.length ? [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "italic" }], text: r.table.notes.join(" ") }] }] : []),
    ]).run();
    onMessage(`Inserted "${r.table.title}". It stays linked to the review: use Update linked tables and figures to refresh it.`);
    onClose();
  }
  async function insertFigure(id: ReviewFigureId) {
    setBusy(true); setError(null);
    try {
      const d = await drawReviewFigure(studyId, id, userId, manuscriptId);
      editor.chain().focus().insertContent({ type: "figure", attrs: { path: d.path, width: d.width, height: d.height, caption: d.title, alt: d.title, linkedReview: id } }).run();
      onMessage(`Inserted "${d.title}". It stays linked to the review: use Update linked tables and figures to draw it again.`);
      onClose();
    } catch (e) { setError((e as Error).message || "The figure could not be drawn."); }
    finally { setBusy(false); }
  }

  const item = "rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50";
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="rv-title" className="fixed inset-0 z-50 flex items-start justify-center bg-navy/30 p-2 pt-16 sm:p-4 sm:pt-20">
      <div className="max-h-[75vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-4 shadow-xl sm:p-5">
        <div className="flex items-center justify-between">
          <h2 id="rv-title" className="text-base font-semibold text-navy">Insert from the review</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-navy/60 hover:text-navy"><X className="h-4 w-4" /></button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {busy && <p role="status" className="mt-3 text-sm text-navy/60">Building...</p>}
        <h3 className="mt-4 text-sm font-medium text-navy">Tables</h3>
        <div className="mt-2 flex flex-wrap gap-2">{REVIEW_TABLES.map((t) => <button key={t.id} type="button" disabled={busy} className={item} onClick={() => void insertTable(t.id)}>{t.label}</button>)}</div>
        <h3 className="mt-4 text-sm font-medium text-navy">Figures</h3>
        {!figures && <p className="mt-2 text-sm text-navy/60" role="status">Loading...</p>}
        <div className="mt-2 flex flex-wrap gap-2">{(figures ?? []).map((f) => <button key={f.id} type="button" disabled={busy} className={item} onClick={() => void insertFigure(f.id)}>{f.label}</button>)}</div>
      </div>
    </div>
  );
}

/** Refreshes every review table and figure in the manuscript from the review as it is now. */
export async function updateReviewItems(studyId: string, editor: Editor, userId: string, manuscriptId: string): Promise<{ found: number; text: string }> {
  const found: { pos: number; kind: "table" | "figure"; id: string }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "table" && typeof node.attrs.linkedReview === "string") { found.push({ pos, kind: "table", id: node.attrs.linkedReview }); return false; }
    if (node.type.name === "figure" && typeof node.attrs.linkedReview === "string") found.push({ pos, kind: "figure", id: node.attrs.linkedReview });
    return true;
  });
  if (!found.length) return { found: 0, text: "" };
  let updated = 0, failed = 0, moved = 0;
  // From the end, so earlier positions stay valid when a table changes size.
  for (const f of [...found].sort((a, b) => b.pos - a.pos)) {
    try {
      if (f.kind === "table") {
        const r = await getReviewTable(studyId, f.id as ReviewTableId);
        if (!r.table) { failed++; continue; }
        const now = editor.state.doc.nodeAt(f.pos);
        if (!now || now.type.name !== "table" || now.attrs.linkedReview !== f.id) { moved++; continue; }
        editor.view.dispatch(editor.state.tr.replaceWith(f.pos, f.pos + now.nodeSize, editor.schema.nodeFromJSON(reviewTableNode(r.table, f.id as ReviewTableId))));
      } else {
        const d = await drawReviewFigure(studyId, f.id as ReviewFigureId, userId, manuscriptId);
        const now = editor.state.doc.nodeAt(f.pos);
        if (!now || now.type.name !== "figure" || now.attrs.linkedReview !== f.id) { moved++; continue; }
        editor.view.dispatch(editor.state.tr.setNodeMarkup(f.pos, undefined, { ...now.attrs, path: d.path, width: d.width, height: d.height }));
      }
      updated++;
    } catch { failed++; }
  }
  const parts = [`${updated} review table${updated === 1 ? "" : "s"} and figure${updated === 1 ? "" : "s"} refreshed`, failed && `${failed} could not be built`, moved && `${moved} left unchanged because the manuscript changed while updating`].filter(Boolean);
  return { found: found.length, text: `${parts.join("; ")}.` };
}
