"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Download, Plus, Trash2 } from "lucide-react";
import { EVIDENCE_COLUMNS, MAX_CELL, evidenceTableCsv, type Cells, type EvidenceColumn, type EvidenceRef, type EvidenceRowData } from "@/lib/evidence/model";
import type { CellProposal } from "@/lib/evidence/fill";
import { addToEvidence, removeEvidenceRow, reorderEvidence, saveEvidenceCells } from "./actions";
import { proposeEvidenceRow, type FillResponse } from "./ai-actions";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { LogoLoader } from "@/components/brand/logo-loader";
import { closeRowFill, finishRowFill, markRowFillUsed, startRowFill, type RowFill, type RowFills } from "@/lib/evidence/fill-state";
import { Hint } from "@/components/ds/hint";

type Status = "saved" | "dirty" | "saving" | "error";
type FillResult = Extract<FillResponse, { ok: true }>["result"];
type Fill = RowFill<FillResult>;
const SAVE_DELAY = 1200;
const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "evidence";

export function EvidenceTable({ studyId, studyTitle, references, initialRows, canWrite }: {
  studyId: string; studyTitle: string; references: EvidenceRef[]; initialRows: EvidenceRowData[]; canWrite: boolean;
}) {
  const [rows, setRows] = useState(initialRows);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  // One entry per row being filled: Fill on one row never shows the other rows as reading or replaces their suggestions.
  const [fills, setFills] = useState<RowFills<FillResult>>({});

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
      const r = await saveEvidenceCells(studyId, id, row.cells, row.updatedAt);
      if (r.ok) {
        setRows((all) => all.map((x) => (x.id === id ? { ...x, updatedAt: r.updatedAt } : x)));
        rowsRef.current = rowsRef.current.map((x) => (x.id === id ? { ...x, updatedAt: r.updatedAt } : x));
        setRowStatus(id, dirty.current.has(id) ? "dirty" : "saved");
      } else if (r.conflict) {
        const c = r.conflict;
        setRows((all) => all.map((x) => (x.id === id ? { ...x, cells: c.cells, updatedAt: c.updatedAt } : x)));
        rowsRef.current = rowsRef.current.map((x) => (x.id === id ? { ...x, cells: c.cells, updatedAt: c.updatedAt } : x));
        dirty.current.delete(id);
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
    if (dirty.current.has(id)) schedule(id);
  }

  function schedule(id: string) {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.set(id, setTimeout(() => { void flush(id); }, SAVE_DELAY));
  }

  function edit(id: string, col: EvidenceColumn, value: string) {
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

  // ---- Suggestions from the reference's PDF: shown for review; a cell changes only when the researcher chooses "Use". ----
  async function fillFromPdf(id: string) {
    setFills((m) => startRowFill(m, id));
    const r = await proposeEvidenceRow(studyId, id, crypto.randomUUID());
    setFills((m) => finishRowFill(m, id, r));
  }
  function acceptProposal(id: string, p: CellProposal) {
    edit(id, p.column, p.value);
    setFills((m) => markRowFillUsed(m, id, p.column));
  }

  async function exportWord() {
    const { evidenceDocxBlob } = await import("@/lib/evidence/docx");
    download(`${fileSafe(studyTitle)}_evidence_table.docx`, await evidenceDocxBlob(rows, refs, `Evidence table: ${studyTitle}`));
  }
  const exportCsv = () => download(`${fileSafe(studyTitle)}_evidence_table.csv`, new Blob([evidenceTableCsv(rows, refs)], { type: "text/csv;charset=utf-8" }));

  const savingNow = Object.values(status).some((s) => s === "saving" || s === "dirty");
  const errorNow = Object.values(status).some((s) => s === "error");

  return (
    <section className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        {canWrite && <button type="button" className={btn} onClick={() => setAdding((v) => !v)} aria-expanded={adding}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add studies from your references</button>}
        <button type="button" className={btn} onClick={() => void exportWord()} disabled={!rows.length}><Download className="h-3.5 w-3.5" aria-hidden="true" /> Word (.docx)</button>
        <button type="button" className={btn} onClick={exportCsv} disabled={!rows.length}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
        <span role="status" aria-live="polite" className={`ml-auto text-xs ${errorNow ? "text-red-700" : "text-navy/60"}`}>
          {!canWrite ? "Read only" : savingNow ? "Saving..." : errorNow ? "Some notes were not saved" : rows.length ? "All notes saved" : ""}
        </span>
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-md px-3 py-2 text-sm ${message.ok ? "bg-soft text-navy" : "border border-red-200 bg-red-50 text-red-800"}`}>{message.text}</p>}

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
        <div className="mt-4 overflow-x-auto rounded-md border border-line bg-white">
          <table className="w-full min-w-[1200px] text-sm">
            <thead>
              <tr className="bg-paper text-left text-xs text-navy/70">
                <th scope="col" className="w-56 px-2 py-2">Study</th>
                {EVIDENCE_COLUMNS.map((c) => <th key={c.id} scope="col" className="px-2 py-2">{c.label}</th>)}
                {canWrite && <th scope="col" className="w-20 px-2 py-2"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const ref = refs.get(r.referenceId);
                const st = status[r.id];
                const fill = fills[r.id];
                return (
                  <Fragment key={r.id}>
                  <tr className="border-t border-line align-top">
                    <th scope="row" className="px-2 py-2 text-left font-normal">
                      <span className="block font-medium text-navy">{ref?.label ?? "Reference removed"}</span>
                      {ref && (ref.link ? <a href={ref.link} target="_blank" rel="noopener noreferrer" className="block text-xs text-navy/70 hover:text-cobalt">{ref.title}</a> : <span className="block text-xs text-navy/70">{ref.title}</span>)}
                      {ref?.journal && <span className="block text-xs text-navy/55">{ref.journal}{ref.year ? ` ${ref.year}` : ""}</span>}
                      {st === "error" && <span className="mt-1 block text-xs text-red-700">Not saved</span>}
                    </th>
                    {EVIDENCE_COLUMNS.map((c) => (
                      <td key={c.id} className="px-1 py-1">
                        {canWrite ? (
                          <textarea aria-label={`${c.label} for ${ref?.label ?? "this study"}`} rows={4} maxLength={MAX_CELL} value={r.cells[c.id] ?? ""}
                            onChange={(e) => edit(r.id, c.id, e.target.value)} onBlur={() => { if (dirty.current.has(r.id)) void flush(r.id); }}
                            className="w-full min-w-[9rem] rounded border border-navy/20 bg-white p-1.5 text-xs text-navy focus:border-cobalt focus:outline-none" />
                        ) : <p className="whitespace-pre-line p-1.5 text-xs text-navy">{r.cells[c.id] ?? ""}</p>}
                      </td>
                    ))}
                    {canWrite && (
                      <td className="px-1 py-2">
                        <div className="flex flex-col items-center gap-1">
                          <AiButton label="Fill" busyLabel="Reading" busy={!!fill?.busy} aria-label={`Fill ${ref?.label ?? "this study"} from its PDF with AI`} title="Fill this row from the PDF" onClick={() => void fillFromPdf(r.id)} />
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
                  {fill && (
                    <tr className="bg-soft/30">
                      <td colSpan={1 + EVIDENCE_COLUMNS.length + (canWrite ? 1 : 0)} className="px-3 py-3">
                        <FillPanel fill={fill} cells={r.cells} label={ref?.label ?? "this study"} onUse={(p) => acceptProposal(r.id, p)} onClose={() => setFills((m) => closeRowFill(m, r.id))} />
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

function FillPanel({ fill, cells, label, onUse, onClose }: { fill: Fill; cells: Cells; label: string; onUse: (p: CellProposal) => void; onClose: () => void }) {
  if (fill.busy) return <div className="flex items-center gap-2 text-sm text-navy/70"><LogoLoader size={22} label={`Reading the PDF for ${label}`} /><span aria-hidden="true">Reading the PDF for {label}... this can take up to a minute.</span></div>;
  if (fill.error || !fill.result) {
    return (
      <div className="flex flex-wrap items-start gap-3">
        <AiError message={fill.error ?? "No suggestions."} className="min-w-0 flex-1" />
        <button type="button" onClick={onClose} className="text-xs text-navy/60 underline">Close</button>
      </div>
    );
  }
  const { proposals, dropped, pdfTitle, credits } = fill.result;
  return (
    <div aria-label={`Suggestions for ${label}`}>
      <AiLabel className="mb-1.5" note="Suggested by AI from this PDF. Each value comes with the words it was taken from, found in the PDF, but check it before you use it." />
      <div className="flex flex-wrap items-start gap-3">
        <p className="text-sm text-navy">
          Suggestions from <span className="font-medium">{pdfTitle}</span>.
        </p>
        <button type="button" onClick={onClose} className="ml-auto text-xs text-navy/60 underline">Close</button>
      </div>
      {proposals.length === 0 ? (
        <p className="mt-2 text-sm text-navy/70">The PDF did not clearly state any of the columns, so there is nothing to suggest.</p>
      ) : (
        <ul className="mt-2 grid gap-2 md:grid-cols-2">
          {proposals.map((p) => {
            const used = fill.used.has(p.column);
            const current = cells[p.column]?.trim();
            return (
              <li key={p.column} className="rounded-md border border-line bg-white p-3 text-sm">
                <div className="flex items-start gap-2">
                  <span className="text-xs font-medium text-navy/70">{p.label}</span>
                  <button type="button" disabled={used} onClick={() => onUse(p)} aria-label={`Use the suggested ${p.label.toLowerCase()}`}
                    className="ml-auto rounded-md border border-cobalt px-2 py-0.5 text-xs font-medium text-cobalt hover:bg-cobalt hover:text-white disabled:border-teal disabled:bg-teal disabled:text-white">{used ? "Used" : current ? "Use (replaces)" : "Use"}</button>
                </div>
                <p className="mt-1 text-navy">{p.value}</p>
                <blockquote className="mt-1.5 border-l-2 border-line pl-2 text-xs text-navy/75">&ldquo;{p.quote}&rdquo; <span className="text-navy/55">PDF page {p.page}</span></blockquote>
                {current && !used && <p className="mt-1.5 text-xs text-navy/55">Now in the table: {current.length > 140 ? `${current.slice(0, 140)}...` : current}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {dropped > 0 && <p className="mt-2 text-xs text-navy/55">{dropped} {dropped === 1 ? "suggestion was" : "suggestions were"} left out because the quoted words could not be found in the PDF.</p>}
      <p className="mt-1 text-xs text-navy/55">{credits > 0 ? `${credits.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credits used.` : ""}</p>
    </div>
  );
}
