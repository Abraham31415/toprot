"use client";

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import { DEFAULT_REPORT, formatCell } from "@/components/datastudio/result-view";
import { linkedTableNode, tableHash, tableUpdate } from "@/lib/writing/linked-table";
import type { DocNode } from "@/lib/writing/doc";
import { SKIP_TRACKING } from "./track-changes";
import { getLinkedTable, listLinkableTables, type LinkableAnalysis } from "@/app/studies/[id]/writing/actions";

const fmt = (v: string | number | null, kind: string | undefined) => formatCell(v, kind, DEFAULT_REPORT);

/** Picks one result table from a saved Data Studio analysis and inserts it, linked, at the cursor. */
export function LinkedTableDialog({ studyId, editor, onClose, onMessage }: { studyId: string; editor: Editor; onClose: () => void; onMessage: (m: string) => void }) {
  const [list, setList] = useState<LinkableAnalysis[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    listLinkableTables(studyId).then((r) => { if (!live) return; if (r.error) setError(r.error); else setList(r.analyses ?? []); });
    return () => { live = false; };
  }, [studyId]);

  async function insert(a: LinkableAnalysis, tableIndex: number) {
    setBusy(true);
    const r = await getLinkedTable(studyId, a.id, tableIndex);
    setBusy(false);
    if (!r.table) { setError(r.error ?? "Could not load that table."); return; }
    const node = linkedTableNode(r.table, { analysisId: r.table.analysisId ?? a.id, tableIndex: r.table.tableIndex ?? tableIndex }, fmt);
    editor.chain().focus().insertContent([
      { type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: r.table.title }] },
      node,
      ...(r.table.notes?.length ? [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "italic" }], text: r.table.notes.join(" ") }] }] : []),
    ]).run();
    onMessage(`Inserted "${r.table.title}" from "${a.title}" (dataset version ${r.table.version}). It stays linked: use Update linked tables to refresh it.`);
    onClose();
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="lt-title" className="fixed inset-0 z-50 flex items-start justify-center bg-navy/30 p-4 pt-20">
      <div className="max-h-[70vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 id="lt-title" className="text-base font-semibold text-navy">Insert a Data Studio table</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-navy/60 hover:text-navy"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-1 text-sm text-navy/65">The table stays linked to the saved analysis.</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {!list && !error && <p className="mt-4 text-sm text-navy/60" role="status">Loading saved analyses...</p>}
        {list && !list.length && <p className="mt-4 text-sm text-navy/60">No saved analyses with tables yet. Run an analysis in Data Studio first.</p>}
        <ul className="mt-3 divide-y divide-line">
          {(list ?? []).map((a) => (
            <li key={a.id} className="py-3">
              <p className="text-sm font-medium text-navy">{a.title}</p>
              <p className="text-xs text-navy/60">{a.dataset}, version {a.version} · {new Date(a.createdAt).toLocaleDateString("en-GB")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {a.tables.map((t, k) => (
                  <button key={k} type="button" disabled={busy} onClick={() => void insert(a, k)} className="rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50">{t}</button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export type TableUpdateCounts = { found: number; updated: number; same: number; missing: number; moved: number; stale: number; shifted: number; kept: number; keptChanged: number };

/**
 * Brings every linked table in the document up to date with its saved analysis. A table edited in the manuscript is never replaced:
 * it is kept, and marked when the result changed in Data Studio since. Returns the counts, and a summary for the person.
 */
export async function updateLinkedTableCounts(studyId: string, editor: Editor): Promise<TableUpdateCounts> {
  const found: { pos: number; analysisId: string; tableIndex: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "table" && typeof node.attrs.linkedAnalysis === "string") {
      found.push({ pos, analysisId: node.attrs.linkedAnalysis, tableIndex: Number(node.attrs.linkedTable ?? 0) });
      return false;
    }
    return true;
  });
  const c: TableUpdateCounts = { found: found.length, updated: 0, same: 0, missing: 0, moved: 0, stale: 0, shifted: 0, kept: 0, keptChanged: 0 };
  if (!found.length) return c;
  const fresh = await Promise.all(found.map((f) => getLinkedTable(studyId, f.analysisId, f.tableIndex)));
  let tr = editor.state.tr, changed = false;
  // Replace from the end so earlier positions stay valid.
  for (let k = found.length - 1; k >= 0; k--) {
    const t = fresh[k].table;
    if (!t) { c.missing++; continue; }
    // The manuscript may have changed while the tables loaded: only touch the table if it is still where it was.
    const now = tr.doc.nodeAt(found[k].pos);
    if (!now || now.type.name !== "table" || now.attrs.linkedAnalysis !== found[k].analysisId) { c.shifted++; continue; }
    // A table whose analysis was re-run on newer data now points to the newest run.
    const link = { analysisId: t.analysisId ?? found[k].analysisId, tableIndex: t.tableIndex ?? found[k].tableIndex };
    const json = linkedTableNode(t, link, fmt);
    const what = tableUpdate(now.toJSON() as DocNode, json);
    if (what === "kept" || what === "kept_changed") {
      c.kept++;
      if (what === "kept_changed") {
        c.keptChanged++;
        if (!now.attrs.linkChanged) { tr = tr.setNodeMarkup(found[k].pos, undefined, { ...now.attrs, linkChanged: true }); changed = true; }
      }
      continue;
    }
    if (what === "same" && link.analysisId === found[k].analysisId) { c.same++; continue; }
    if (link.analysisId !== found[k].analysisId) c.moved++;
    if (t.stale) c.stale++;
    tr = tr.replaceWith(found[k].pos, found[k].pos + now.nodeSize, editor.schema.nodeFromJSON(json));
    changed = true;
    // A table placed before edits were tracked, with the same text: it only gains its hash.
    if (link.analysisId === found[k].analysisId && tableHash(now.toJSON() as DocNode) === json.attrs?.linkedHash) c.same++;
    else c.updated++;
  }
  if (changed) editor.view.dispatch(tr.setMeta(SKIP_TRACKING, true));
  return c;
}

export function tableSummary(c: TableUpdateCounts): string {
  if (!c.found) return "This manuscript has no linked tables.";
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  return [
    `${n(c.updated, "linked table")} updated${c.moved ? ` (${c.moved} now from a newer run on newer data)` : ""}${c.same ? `, ${c.same} already up to date` : ""}`,
    c.kept && `${n(c.kept, "table")} you edited kept as you left ${c.kept === 1 ? "it" : "them"}${c.keptChanged ? ` (${c.keptChanged} changed in Data Studio since, marked)` : ""}`,
    c.missing && `${c.missing} could not be found in Data Studio any more (left unchanged)`,
    c.shifted && `${c.shifted} left unchanged because the manuscript changed while updating (update again)`,
  ].filter(Boolean).join("; ") + "." + (c.stale ? ` ${c.stale} ${c.stale === 1 ? "comes" : "come"} from results on earlier data: re-run ${c.stale === 1 ? "it" : "them"} in Data Studio, then update again.` : "");
}

/** Updates every linked table (see updateLinkedTableCounts). Returns a summary for the person. */
export async function updateLinkedTables(studyId: string, editor: Editor): Promise<string> {
  return tableSummary(await updateLinkedTableCounts(studyId, editor));
}
