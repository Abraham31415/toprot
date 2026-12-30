"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronDown, Columns3, Download, Plus, Trash2 } from "lucide-react";
import { MAX_CELL, allColumns, cleanCells, isBlank, evidenceTableCsv, type Cells, type ColumnId, type CustomColumn, type EvidenceRef, type EvidenceRowData } from "@/lib/evidence/model";
import { fillColumns, mergeSuggestions, neededColumns, type CellSuggestion } from "@/lib/evidence/fill";
import { addToEvidence, removeEvidenceRow, reorderEvidence, resolveSuggestions, saveEvidenceCells } from "./actions";
import { fillRowFromPdf, fillRowsFromAbstracts, type FillResponse } from "./ai-actions";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { ColumnsPanel } from "./columns-panel";
import { FillAll } from "./fill-all";
import { recoverAnswer } from "./recover";
import { SuggestedValue, UsedSource } from "./suggested-value";
import { Hint } from "@/components/ds/hint";

type Status = "saved" | "dirty" | "saving" | "error";
/** yes: the paid tools are on. upgrade: this plan does not have them. not_ready: the database update has not been run yet. */
export type ToolAccess = "yes" | "upgrade" | "not_ready";
const SAVE_DELAY = 1200;
const RETRY_DELAY = 5000;
/** Cells in a fixed order, to compare two versions of a row. */
const sameCells = (c: Cells) => JSON.stringify(Object.entries(cleanCells(c)).sort(([a], [b]) => a.localeCompare(b)));
const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "evidence";

export function EvidenceTable({ studyId, studyTitle, references, initialRows, canWrite, initialColumns, initialSuggestions, access, abstracts, pdfs }: {
  studyId: string; studyTitle: string; references: EvidenceRef[]; initialRows: EvidenceRowData[]; canWrite: boolean;
  initialColumns: CustomColumn[]; initialSuggestions: CellSuggestion[]; access: ToolAccess;
  /** References with a saved abstract, and with a PDF filed against them. */
  abstracts: string[]; pdfs: string[];
}) {
  const [rows, setRows] = useState(initialRows);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [custom, setCustom] = useState(initialColumns);
  const [suggestions, setSuggestions] = useState(initialSuggestions);
  const [panel, setPanel] = useState<"fill" | "columns" | "upgrade" | null>(null);
  // Rows being read one at a time, and why one could not be: Fill on one row never blocks the others.
  const [reading, setReading] = useState<Set<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [useColumn, setUseColumn] = useState("");
  // The last group of suggestions used together, with what each cell held before, so it can be undone.
  const [undo, setUndo] = useState<{ s: CellSuggestion; before: string }[] | null>(null);
  // Studies ticked for Fill all. None ticked means every study.
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  // On a phone each study is a card, closed until tapped.
  const [open, setOpen] = useState<Set<string>>(new Set());

  const columns = useMemo(() => allColumns(custom), [custom]);
  const canFill = useMemo(() => fillColumns(custom), [custom]);
  const hasAbstract = useMemo(() => new Set(abstracts), [abstracts]);
  const hasPdf = useMemo(() => new Set(pdfs), [pdfs]);
  const byCell = useMemo(() => new Map(suggestions.map((s) => [`${s.rowId}|${s.column}`, s])), [suggestions]);
  /** Suggestions waiting on an empty cell. A cell with the researcher's own text never shows one. */
  const pending = useMemo(() => {
    const cells = new Map(rows.map((r) => [r.id, r.cells]));
    return suggestions.filter((s) => s.state === "suggested" && s.value && cells.has(s.rowId) && isBlank(s.column, cells.get(s.rowId)![s.column]) && columns.some((c) => c.id === s.column));
  }, [suggestions, rows, columns]);
  const waitingColumns = columns.map((c) => ({ ...c, n: pending.filter((s) => s.column === c.id).length })).filter((c) => c.n);

  const refs = useMemo(() => new Map(references.map((r) => [r.id, r])), [references]);
  const inTable = useMemo(() => new Set(rows.map((r) => r.referenceId)), [rows]);
  const available = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return references.filter((r) => !inTable.has(r.id) && (!q || `${r.label} ${r.title} ${r.journal} ${r.year}`.toLowerCase().includes(q)));
  }, [references, inTable, filter]);

  // ---- Saving: one save at a time per row; edits made during a save are sent straight after it. ----
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inflight = useRef(new Map<string, Promise<void>>());
  const dirty = useRef(new Set<string>());
  // What was sent in a save whose answer never came back. It may have been saved, so the next save must not read as someone else's change.
  const unanswered = useRef(new Map<string, string>());

  const setRowStatus = (id: string, s: Status) => setStatus((m) => ({ ...m, [id]: s }));

  async function flush(id: string): Promise<void> {
    const t = timers.current.get(id);
    if (t) { clearTimeout(t); timers.current.delete(id); }
    const running = inflight.current.get(id);
    if (running) { await running; }
    if (!dirty.current.has(id)) return;
    const row = rowsRef.current.find((r) => r.id === id);
    if (!row) { dirty.current.delete(id); return; }
    dirty.current.delete(id);
    setRowStatus(id, "saving");
    const p = (async () => {
      const r = await saveEvidenceCells(studyId, id, row.cells, row.updatedAt).catch(() => null);
      if (!r) {
        unanswered.current.set(id, sameCells(row.cells));
        dirty.current.add(id);
        setRowStatus(id, "error");
        return;
      }
      const lost = unanswered.current.get(id);
      unanswered.current.delete(id);
      if (!r.ok && r.conflict && lost === sameCells(r.conflict.cells)) {
        const at = r.conflict.updatedAt;
        setRows((all) => all.map((x) => (x.id === id ? { ...x, updatedAt: at } : x)));
        rowsRef.current = rowsRef.current.map((x) => (x.id === id ? { ...x, updatedAt: at } : x));
        dirty.current.add(id);
        setRowStatus(id, "dirty");
      } else if (r.ok) {
        setRows((all) => all.map((x) => (x.id === id ? { ...x, updatedAt: r.updatedAt } : x)));
        rowsRef.current = rowsRef.current.map((x) => (x.id === id ? { ...x, updatedAt: r.updatedAt } : x));
        setRowStatus(id, dirty.current.has(id) ? "dirty" : "saved");
      } else if (r.conflict) {
        const c = r.conflict;
        setRows((all) => all.map((x) => (x.id === id ? { ...x, cells: c.cells, updatedAt: c.updatedAt } : x)));
        rowsRef.current = rowsRef.current.map((x) => (x.id === id ? { ...x, cells: c.cells, updatedAt: c.updatedAt } : x));
        dirty.current.delete(id);
        // A suggestion whose value did not reach the saved row waits to be checked again.
        setSuggestions((all) => all.map((s) => (s.rowId === id && s.state === "used" && !c.cells[s.column]?.trim() ? { ...s, state: "suggested" as const } : s)));
        setRowStatus(id, "error");
        setMessage({ ok: false, text: r.error });
      } else {
        dirty.current.add(id);
        setRowStatus(id, "error");
        setMessage({ ok: false, text: r.error });
      }
    })();
    inflight.current.set(id, p);
    await p;
    if (inflight.current.get(id) === p) inflight.current.delete(id);
    if (dirty.current.has(id)) schedule(id, unanswered.current.has(id) ? RETRY_DELAY : SAVE_DELAY);
  }

  function schedule(id: string, delay = SAVE_DELAY) {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.set(id, setTimeout(() => { void flush(id); }, delay));
  }

  function edit(id: string, col: ColumnId, value: string) {
    const v = value.slice(0, MAX_CELL);
    setRows((all) => all.map((r) => (r.id === id ? { ...r, cells: { ...r.cells, [col]: v } as Cells } : r)));
    rowsRef.current = rowsRef.current.map((r) => (r.id === id ? { ...r, cells: { ...r.cells, [col]: v } as Cells } : r));
    dirty.current.add(id);
    setRowStatus(id, "dirty");
    schedule(id);
  }

  // Leaving the page with notes not yet sent: send them, and ask the browser to warn.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") for (const id of dirty.current) void flush(id); };
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current.size) { e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    const pending = timers.current;
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("beforeunload", onUnload); pending.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Adding, removing, ordering ----
  async function add(ids: string[]) {
    if (!ids.length) return;
    setBusy(true); setMessage(null);
    const r = await addToEvidence(studyId, ids);
    setBusy(false);
    if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
    setRows((all) => [...all, ...r.added.map((x) => ({ id: x.id, referenceId: x.referenceId, order: x.order, cells: {}, updatedAt: x.updatedAt }))]);
    setPick(new Set()); setAdding(false);
    setMessage({ ok: true, text: `${r.added.length} ${r.added.length === 1 ? "study" : "studies"} added.` });
  }

  async function remove(id: string) {
    setConfirmRemove(null); setBusy(true);
    const t = timers.current.get(id); if (t) clearTimeout(t);
    dirty.current.delete(id);
    const r = await removeEvidenceRow(studyId, id);
    setBusy(false);
    if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
    setRows((all) => all.filter((x) => x.id !== id));
  }

  async function move(index: number, by: -1 | 1) {
    const j = index + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[index], next[j]] = [next[j], next[index]];
    setRows(next);
    const r = await reorderEvidence(studyId, next.map((x) => x.id));
    if (!r.ok) { setMessage({ ok: false, text: r.error }); setRows(rows); }
  }

  // ---- Suggestions: shown on empty cells for review. A cell changes only when the researcher chooses Use. ----
  const addSuggestions = (fresh: CellSuggestion[]) => setSuggestions((all) => mergeSuggestions(all, fresh));

  async function fillRow(row: EvidenceRowData) {
    if (access === "upgrade") { setPanel("upgrade"); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setReading((s) => new Set(s).add(row.id));
    setRowErrors((m) => { const n = { ...m }; delete n[row.id]; return n; });
    await flush(row.id);
    const key = crypto.randomUUID();
    const source = hasPdf.has(row.referenceId) ? "pdf" as const : "abstract" as const;
    const r: FillResponse = await (source === "pdf" ? fillRowFromPdf(studyId, row.id, key, true) : fillRowsFromAbstracts(studyId, [row.id], key, true)).catch(async () => {
      const cells = rowsRef.current.find((x) => x.id === row.id)?.cells ?? row.cells;
      const found = await recoverAnswer(studyId, [{ rowId: row.id, columns: neededColumns(cells, canFill, suggestions.filter((s) => s.rowId === row.id), source, true) }], source, { stop: { current: false } });
      return found ? { ok: true, suggestions: found, credits: 0 } : { ok: false, error: "The connection was lost. Try again." };
    });
    setReading((s) => { const n = new Set(s); n.delete(row.id); return n; });
    if (r.ok) { addSuggestions(r.suggestions); setOpen((s) => new Set(s).add(row.id)); } else setRowErrors((m) => ({ ...m, [row.id]: r.error }));
  }

  function resolve(list: CellSuggestion[], how: "used" | "dismissed") {
    if (!list.length) return;
    const keys = new Set(list.map((s) => `${s.rowId}|${s.column}`));
    if (how === "used") {
      const cells = new Map(rowsRef.current.map((r) => [r.id, r.cells]));
      setUndo(list.length > 1 ? list.map((s) => ({ s, before: cells.get(s.rowId)?.[s.column] ?? "" })) : null);
    }
    if (how === "used") for (const s of list) edit(s.rowId, s.column, s.value!);
    setSuggestions((all) => (how === "used" ? all.map((s) => (keys.has(`${s.rowId}|${s.column}`) ? { ...s, state: "used" as const } : s)) : all.filter((s) => !keys.has(`${s.rowId}|${s.column}`))));
    void resolveSuggestions(studyId, list.map((s) => ({ rowId: s.rowId, column: s.column })), how).catch(() => undefined);
  }

  /** Takes back the last group used together. A cell rewritten since then is left alone. */
  function undoUse() {
    const cells = new Map(rowsRef.current.map((r) => [r.id, r.cells]));
    const back = (undo ?? []).filter(({ s }) => cells.get(s.rowId)?.[s.column] === s.value);
    setUndo(null);
    if (!back.length) return;
    for (const { s, before } of back) edit(s.rowId, s.column, before);
    const keys = new Set(back.map(({ s }) => `${s.rowId}|${s.column}`));
    setSuggestions((all) => all.map((s) => (keys.has(`${s.rowId}|${s.column}`) ? { ...s, state: "suggested" as const } : s)));
    void resolveSuggestions(studyId, back.map(({ s }) => ({ rowId: s.rowId, column: s.column })), "suggested").catch(() => undefined);
  }

  function columnRemoved(id: ColumnId) {
    setCustom((all) => all.filter((c) => c.id !== id));
    setSuggestions((all) => all.filter((s) => s.column !== id));
    const drop = (r: EvidenceRowData) => { const cells: Cells = { ...r.cells }; delete cells[id]; return { ...r, cells }; };
    setRows((all) => all.map(drop));
    rowsRef.current = rowsRef.current.map(drop);
  }

  async function exportWord() {
    const { evidenceDocxBlob } = await import("@/lib/evidence/docx");
    download(`${fileSafe(studyTitle)}_evidence_table.docx`, await evidenceDocxBlob(rows, refs, `Evidence table: ${studyTitle}`, columns));
  }
  const exportCsv = () => download(`${fileSafe(studyTitle)}_evidence_table.csv`, new Blob([evidenceTableCsv(rows, refs, columns)], { type: "text/csv;charset=utf-8" }));

  const savingNow = Object.values(status).some((s) => s === "saving" || s === "dirty");
  const errorNow = Object.values(status).some((s) => s === "error");

  return (
    <section className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        {canWrite && <button type="button" className={btn} onClick={() => setAdding((v) => !v)} aria-expanded={adding}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add studies from your references</button>}
        {canWrite && access !== "not_ready" && (
          <>
            <AiButton label="Fill all" size="sm" disabled={!rows.length} aria-expanded={panel === "fill"} onClick={() => setPanel((p) => (access === "upgrade" ? "upgrade" : p === "fill" ? null : "fill"))} />
            <button type="button" className={btn} aria-expanded={panel === "columns"} onClick={() => setPanel((p) => (p === "columns" ? null : "columns"))}><Columns3 className="h-3.5 w-3.5" aria-hidden="true" /> Your columns</button>
            {access === "upgrade" && <span className="rounded-full bg-cobalt/10 px-2 py-0.5 text-xs font-medium text-cobalt-dark">Pro</span>}
          </>
        )}
        <button type="button" className={btn} onClick={() => void exportWord()} disabled={!rows.length}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Word (.docx)</button>
        <button type="button" className={btn} onClick={exportCsv} disabled={!rows.length}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
        <span role="status" aria-live="polite" className={`ml-auto text-xs ${errorNow ? "text-red-700" : "text-navy/60"}`}>
          {!canWrite ? "Read only" : savingNow ? "Saving..." : errorNow ? "Some notes were not saved" : rows.length ? "All notes saved" : ""}
        </span>
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-md px-3 py-2 text-sm ${message.ok ? "bg-soft text-navy" : "border border-red-200 bg-red-50 text-red-800"}`}>{message.text}</p>}

      {panel === "upgrade" && canWrite && (
        <div className="mt-3 rounded-md border border-line bg-white p-4 text-sm text-navy">
          <p className="font-medium">Fill the whole table at once</p>
          <p className="mt-1 text-navy/75">On the paid plans, AI reads the abstract or PDF of every study and proposes values for your columns, each with the words it came from. You can also add your own columns, such as diagnostic criteria or response rate.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/pricing" className="rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark">See plans</Link>
            <button type="button" className={btn} onClick={() => setPanel(null)}>Close</button>
          </div>
        </div>
      )}
      {panel === "columns" && canWrite && (
        <ColumnsPanel studyId={studyId} custom={custom} canAdd={access === "yes"} onAdded={(c) => setCustom((all) => [...all, c])}
          onChanged={(c) => setCustom((all) => all.map((x) => (x.id === c.id ? c : x)))} onRemoved={columnRemoved} />
      )}
      {access === "yes" && canWrite && (
        <FillAll shown={panel === "fill"} studyId={studyId} rows={rows} ticked={ticked} columns={canFill} suggestions={suggestions} hasAbstract={hasAbstract} hasPdf={hasPdf}
          beforeRun={async () => { for (const id of [...dirty.current]) await flush(id); }} onSuggestions={addSuggestions} />
      )}
      {canWrite && undo && (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-soft px-3 py-2 text-sm text-navy">
          {undo.length} values added.
          <button type="button" className={btn} onClick={undoUse}>Undo</button>
          <button type="button" className="text-xs text-navy/60 underline" onClick={() => setUndo(null)}>Close</button>
        </div>
      )}
      {canWrite && pending.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-cobalt/30 bg-soft/50 px-3 py-2 text-sm text-navy">
          <span role="status">{pending.length} {pending.length === 1 ? "suggestion" : "suggestions"} to check</span>
          <AiLabel note="Suggested by AI. Tap a suggestion to see the words it was taken from." />
          <span className="flex flex-wrap items-center gap-2 md:ml-auto">
            {pending.length > 1 && <button type="button" className="min-h-8 rounded-md bg-cobalt px-3 text-xs font-medium text-white hover:bg-cobalt-dark" onClick={() => resolve(pending, "used")}>Use all {pending.length}</button>}
            <label htmlFor="ev-use" className="sr-only">Column to use all suggestions from</label>
            <select id="ev-use" value={waitingColumns.some((c) => c.id === useColumn) ? useColumn : ""} onChange={(e) => setUseColumn(e.target.value)} className="rounded-md border border-navy/25 bg-white px-2 py-1.5 text-xs text-navy">
              <option value="">Choose a column</option>
              {waitingColumns.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.n})</option>)}
            </select>
            <button type="button" className={btn} disabled={!waitingColumns.some((c) => c.id === useColumn)} onClick={() => resolve(pending.filter((s) => s.column === useColumn), "used")}>Use column</button>
          </span>
        </div>
      )}

      {adding && canWrite && (
        <div className="mt-3 rounded-md border border-line bg-white p-4">
          {references.length === 0 ? (
            <p className="text-sm text-navy/70">This project has no references yet. Find papers in the <Link href={`/literature?study=${studyId}`} className="text-cobalt underline">Literature Explorer</Link> or add them on the <Link href={`/studies/${studyId}/references`} className="text-cobalt underline">References</Link> tab.</p>
          ) : available.length === 0 && !filter ? (
            <p className="text-sm text-navy/70">Every reference in this project is already in the table.</p>
          ) : (
            <>
              <label htmlFor="ev-filter" className="block text-xs font-medium text-navy/70">Search your references</label>
              <input id="ev-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="mt-1 w-full max-w-md rounded-md border border-navy/25 px-3 py-2 text-sm" placeholder="Author, title, journal or year" />
              <ul className="mt-2 max-h-72 overflow-y-auto rounded-md border border-line" aria-label="References not in the table">
                {available.map((r) => (
                  <li key={r.id} className="border-b border-line last:border-b-0">
                    <label className="flex cursor-pointer items-start gap-2 p-2 text-sm hover:bg-soft/40">
                      <input type="checkbox" className="mt-1" checked={pick.has(r.id)} onChange={() => setPick((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
                      <span><span className="font-medium text-navy">{r.label}</span> <span className="text-navy/75">{r.title}</span></span>
                    </label>
                  </li>
                ))}
                {available.length === 0 && <li className="p-3 text-sm text-navy/60">No matches.</li>}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={busy || !pick.size} onClick={() => void add([...pick])} className="rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">Add {pick.size || ""} selected</button>
                <button type="button" disabled={busy || !available.length} onClick={() => void add(available.map((r) => r.id))} className={btn}>Add all {available.length} shown</button>
              </div>
            </>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="mt-6 rounded-md border border-dashed border-navy/25 bg-white p-8 text-center text-sm text-navy/65">
          <p>No studies in the evidence table yet.</p>
          <p className="mt-1">
            {canWrite ? <>Add studies from your references above, or tick &quot;Also add to the evidence table&quot; when you save papers in the <Link href={`/literature?study=${studyId}`} className="text-cobalt underline">Literature Explorer</Link>.</> : "The project owner or an editor can add studies."}
          </p>
        </div>
      ) : (
        <div className="relative mt-4 md:overflow-x-auto md:rounded-md md:border md:border-line md:bg-white">
          {/* One set of cells for every screen: a table on wide screens, a card per study on a phone. */}
          <table className="w-full text-sm max-md:block md:min-w-[var(--ev-width)]" style={{ "--ev-width": `${240 + columns.length * 150}px` } as React.CSSProperties}>
            <thead className="max-md:hidden">
              <tr className="bg-paper text-left text-xs text-navy/70">
                <th scope="col" className="w-56 px-2 py-2">Study</th>
                {columns.map((c) => <th key={c.id} scope="col" className="px-2 py-2">{c.label}</th>)}
                {canWrite && <th scope="col" className="w-20 px-2 py-2"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody className="max-md:block max-md:space-y-3">
              {rows.map((r, i) => {
                const ref = refs.get(r.referenceId);
                const st = status[r.id];
                const waiting = pending.filter((x) => x.rowId === r.id);
                const isOpen = open.has(r.id);
                const filled = columns.filter((c) => r.cells[c.id]?.trim()).length;
                return (
                  <Fragment key={r.id}>
                  <tr className="border-line align-top max-md:block max-md:rounded-md max-md:border max-md:bg-white max-md:p-3 md:border-t">
                    <th scope="row" className="text-left font-normal max-md:block md:px-2 md:py-2">
                      {panel === "fill" && access === "yes" && canWrite ? (
                        <label className="flex cursor-pointer items-start gap-2 font-medium text-navy">
                          <input type="checkbox" className="mt-1" checked={ticked.has(r.id)} onChange={() => setTicked((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
                          {ref?.label ?? "Reference removed"}
                        </label>
                      ) : <span className="block font-medium text-navy">{ref?.label ?? "Reference removed"}</span>}
                      {ref && (ref.link ? <a href={ref.link} target="_blank" rel="noopener noreferrer" className="block text-xs text-navy/70 hover:text-cobalt">{ref.title}</a> : <span className="block text-xs text-navy/70">{ref.title}</span>)}
                      {ref?.journal && <span className="block text-xs text-navy/55">{ref.journal}{ref.year ? ` ${ref.year}` : ""}</span>}
                      {st === "error" && <span className="mt-1 block text-xs text-red-700">Not saved</span>}
                      {waiting.length > 0 && canWrite && <button type="button" onClick={() => resolve(waiting, "used")} className="mt-1.5 rounded-md border border-cobalt px-2 py-1 text-xs font-medium text-cobalt hover:bg-cobalt hover:text-white">Use this study&apos;s {waiting.length}</button>}
                      <button type="button" aria-expanded={isOpen} onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
                        className="mt-2 flex min-h-9 w-full items-center gap-1 text-xs font-medium text-cobalt md:hidden">
                        <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" /> {isOpen ? "Hide notes" : `Notes: ${filled} of ${columns.length}${waiting.length ? `, ${waiting.length} to check` : ""}`}
                      </button>
                    </th>
                    {columns.map((c) => {
                      const text = r.cells[c.id] ?? "";
                      const sug = byCell.get(`${r.id}|${c.id}`);
                      const name = `${c.label} for ${ref?.label ?? "this study"}`;
                      return (
                        <td key={c.id} className={`md:px-1 md:py-1 ${isOpen ? "max-md:block max-md:pt-2" : "max-md:hidden"}`}>
                          <span className="mb-0.5 block text-xs font-medium text-navy/70 md:hidden" aria-hidden="true">{c.label}</span>
                          {canWrite && isBlank(c.id, text) && sug?.state === "suggested" && <SuggestedValue s={sug} name={name} onUse={() => resolve([sug], "used")} onDismiss={() => resolve([sug], "dismissed")} />}
                          {canWrite ? (
                            <textarea aria-label={name} rows={2} maxLength={MAX_CELL} value={text}
                              onChange={(e) => edit(r.id, c.id, e.target.value)} onBlur={() => { if (dirty.current.has(r.id)) void flush(r.id); }}
                              placeholder={sug?.state === "not_stated" ? (sug.source === "pdf" ? "Not stated in the PDF" : "Not in the abstract") : sug?.state === "unchecked" ? "No value could be confirmed" : undefined}
                              className={`w-full rounded border border-navy/20 bg-white p-1.5 text-navy [field-sizing:content] placeholder:text-navy/45 focus:border-cobalt focus:outline-none max-md:text-sm md:min-w-[9rem] md:text-xs ${sug?.state === "suggested" && isBlank(c.id, text) ? "" : "md:min-h-20"}`} />
                          ) : <p className="whitespace-pre-line p-1.5 text-xs text-navy">{text}</p>}
                          {sug?.state === "used" && text.trim() === sug.value && <UsedSource s={sug} />}
                        </td>
                      );
                    })}
                    {canWrite && (
                      <td className="max-md:block max-md:pt-2 md:px-1 md:py-2">
                        <div className="flex items-center gap-1 md:flex-col">
                          <AiButton label="Fill" busyLabel="Reading" busy={reading.has(r.id)} aria-label={`Fill the empty cells for ${ref?.label ?? "this study"} with AI`} title={`Fill the empty cells from the ${hasPdf.has(r.referenceId) ? "PDF" : "abstract"}`} onClick={() => void fillRow(r)} />
                          <button type="button" aria-label={`Move ${ref?.label ?? "row"} up`} disabled={i === 0} onClick={() => void move(i, -1)} className="rounded p-1 text-navy/60 hover:text-cobalt disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                          <button type="button" aria-label={`Move ${ref?.label ?? "row"} down`} disabled={i === rows.length - 1} onClick={() => void move(i, 1)} className="rounded p-1 text-navy/60 hover:text-cobalt disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                          {confirmRemove === r.id ? (
                            <span className="flex flex-col items-center gap-1 text-xs">
                              <button type="button" onClick={() => void remove(r.id)} className="rounded border border-red-300 px-1.5 py-0.5 text-red-700 hover:bg-red-50">Remove</button>
                              <button type="button" onClick={() => setConfirmRemove(null)} className="text-navy/60 underline">Keep</button>
                            </span>
                          ) : (
                            <button type="button" aria-label={`Remove ${ref?.label ?? "row"} from the table`} onClick={() => setConfirmRemove(r.id)} className="rounded p-1 text-navy/50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                  {rowErrors[r.id] && (
                    <tr className="bg-soft/30 max-md:block">
                      <td colSpan={2 + columns.length} className="px-3 py-2 max-md:block">
                        <div className="flex flex-wrap items-start gap-3">
                          <AiError message={rowErrors[r.id]} className="min-w-0 flex-1" />
                          <button type="button" onClick={() => setRowErrors((m) => { const n = { ...m }; delete n[r.id]; return n; })} className="text-xs text-navy/60 underline">Close</button>
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Hint className="mt-2" label="Removing a study">
        <p>Removing a study here keeps it in your references. Deleting a reference removes its row and notes.</p>
      </Hint>
    </section>
  );
}
