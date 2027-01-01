"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { Operation } from "@/lib/datastudio/transform";
import { isMissing, nRows, type Cell, type Dataset } from "@/lib/datastudio/types";

const ROW_H = 30, OVERSCAN = 10, COL_W = 130;

/**
 * Spreadsheet view. Rows are virtualised (only visible rows are in the DOM), so large datasets scroll smoothly. Sorting and filtering
 * here change only the view; editing a cell records a "set_cells" step that is applied, previewed and saved like any other step.
 */
export function DataGrid({ dataset, editable, onOps, only, onClearOnly, added, focus }: {
  dataset: Dataset; editable: boolean; onOps: (ops: Operation[]) => void;
  /** Shows only these rows (from a check or a quality issue), with what they are, until cleared. */
  only?: { label: string; rows: number[] } | null; onClearOnly?: () => void;
  /** Columns made by steps that are not saved yet, marked "New". */
  added?: Set<string>;
  /** A column to bring into view, such as one just added. */
  focus?: { name: string; at: number } | null;
}) {
  const n = nRows(dataset);
  const [sort, setSort] = useState<{ j: number; desc: boolean } | null>(null);
  const [filter, setFilter] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [edit, setEdit] = useState<{ i: number; j: number; value: string } | null>(null);
  const [sel, setSel] = useState<{ i: number; j: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<number | null>(null);
  useEffect(() => {
    const el = box.current, j = focus ? dataset.variables.findIndex((v) => v.name === focus.name) : -1;
    if (!el || !focus || j < 0 || shown.current === focus.at) return;
    shown.current = focus.at;
    el.scrollTo({ left: Math.max(0, 64 + (j + 1) * COL_W - el.clientWidth) });
  }, [focus, dataset]);

  const order = useMemo(() => {
    let idx = only ? only.rows.filter((i) => i < n) : Array.from({ length: n }, (_, i) => i);
    const q = filter.trim().toLowerCase();
    if (q) idx = idx.filter((i) => dataset.columns.some((c) => c[i] !== null && String(c[i]).toLowerCase().includes(q)));
    if (onlyMissing) idx = idx.filter((i) => dataset.variables.some((v, j) => isMissing(v, dataset.columns[j][i])));
    if (sort) {
      const c = dataset.columns[sort.j];
      idx.sort((a, b) => { const x = c[a], y = c[b]; if (x === y) return a - b; if (x === null) return 1; if (y === null) return -1; const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return sort.desc ? -r : r; });
    }
    return idx;
  }, [dataset, n, filter, onlyMissing, sort, only]);

  const viewH = 520;
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(order.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);

  function commit() {
    if (!edit) return;
    const v = dataset.variables[edit.j];
    const raw = edit.value.trim();
    const old = dataset.columns[edit.j][edit.i];
    const value: Cell = raw === "" ? null : v.type === "numeric" && Number.isFinite(Number(raw)) ? Number(raw) : raw;
    setEdit(null);
    if (value !== old && String(value) !== String(old)) onOps([{ op: "set_cells", edits: [{ row: edit.i, name: v.name, value }] }]);
  }
  function keyNav(e: KeyboardEvent) {
    if (!sel || edit) return;
    const pos = order.indexOf(sel.i);
    const move = (di: number, dj: number) => { const np = Math.max(0, Math.min(order.length - 1, pos + di)); setSel({ i: order[np], j: Math.max(0, Math.min(dataset.variables.length - 1, sel.j + dj)) }); e.preventDefault(); };
    if (e.key === "ArrowDown") move(1, 0); else if (e.key === "ArrowUp") move(-1, 0); else if (e.key === "ArrowRight" || e.key === "Tab") move(0, 1); else if (e.key === "ArrowLeft") move(0, -1);
    else if (e.key === "Enter" && editable) { setEdit({ ...sel, value: dataset.columns[sel.j][sel.i] === null ? "" : String(dataset.columns[sel.j][sel.i]) }); e.preventDefault(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && editable && dataset.columns[sel.j][sel.i] !== null) { onOps([{ op: "set_cells", edits: [{ row: sel.i, name: dataset.variables[sel.j].name, value: null }] }]); e.preventDefault(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "c") { void navigator.clipboard.writeText(String(dataset.columns[sel.j][sel.i] ?? "")); }
  }
  async function paste(e: React.ClipboardEvent) {
    if (!sel || !editable || edit) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const rows = text.replace(/\r/g, "").split("\n").filter((r, k, a) => r !== "" || k < a.length - 1).map((r) => r.split("\t"));
    const pos = order.indexOf(sel.i);
    const edits: { row: number; name: string; value: Cell }[] = [];
    rows.forEach((r, di) => r.forEach((val, dj) => {
      const i = order[pos + di], j = sel.j + dj;
      if (i === undefined || j >= dataset.variables.length) return;
      const v = dataset.variables[j]; const t = val.trim();
      edits.push({ row: i, name: v.name, value: t === "" ? null : v.type === "numeric" && Number.isFinite(Number(t)) ? Number(t) : t });
    }));
    if (edits.length) onOps([{ op: "set_cells", edits: edits.slice(0, 20000) }]);
  }

  const totalW = 64 + dataset.variables.length * COL_W;
  return (
    <div className="space-y-2">
      {only && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-control border border-info-line bg-info-bg px-2 py-1.5 text-sm text-info-ink">
          <span className="min-w-0 flex-1">Showing {only.rows.length} row{only.rows.length === 1 ? "" : "s"}: {only.label}</span>
          {onClearOnly && <button type="button" onClick={onClearOnly} className="text-xs font-medium underline">Show all rows</button>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <input type="search" placeholder="Find in data" aria-label="Find in data" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-56 rounded-control border border-line-strong px-3 py-1.5 text-sm" />
        <label className="flex items-center gap-1.5 text-sm text-ink-soft"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />Rows with missing values</label>
        <span className="type-caption">{order.length.toLocaleString("en-GB")} of {n.toLocaleString("en-GB")} rows shown. {editable ? "Tap a selected cell again, double-click or press Enter to edit; paste a block from a spreadsheet with Ctrl+V." : "Read-only."} Sorting and finding change only the view.</span>
      </div>
      <div ref={box} tabIndex={0} role="grid" aria-rowcount={order.length} aria-colcount={dataset.variables.length} onKeyDown={keyNav} onPaste={paste}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)} className="relative overflow-auto rounded-control border border-line bg-surface focus:outline-2" style={{ height: viewH + 34 }}>
        <div style={{ width: totalW, height: order.length * ROW_H + 34 }}>
          <div role="row" className="sticky top-0 z-10 flex border-b border-line bg-surface-soft text-xs font-semibold text-ink" style={{ height: 34 }}>
            <div className="sticky left-0 z-20 flex w-16 flex-none items-center bg-surface-soft px-2">#</div>
            {dataset.variables.map((v, j) => (
              <button key={v.name} role="columnheader" type="button" title={v.label ?? v.name} onClick={() => setSort((s) => (s?.j === j ? (s.desc ? null : { j, desc: true }) : { j, desc: false }))}
                aria-sort={sort?.j === j ? (sort.desc ? "descending" : "ascending") : "none"} className={`flex flex-none items-center gap-1 truncate border-l border-line px-2 text-left hover:bg-hover ${added?.has(v.name) ? "bg-success-bg" : ""}`} style={{ width: COL_W }}>
                <span className="truncate">{v.name}</span>{sort?.j === j && (sort.desc ? <ArrowDown className="h-3 w-3" aria-hidden="true" /> : <ArrowUp className="h-3 w-3" aria-hidden="true" />)}
                {added?.has(v.name) ? <span className="ml-auto flex-none rounded-full bg-surface px-1.5 text-[10px] font-semibold text-success-ink">New</span>
                  : <span className="ml-auto text-[10px] font-normal text-ink-muted">{v.type === "numeric" ? "123" : v.type === "date" ? "date" : "abc"}</span>}
              </button>
            ))}
          </div>
          {order.slice(first, last).map((i, k) => (
            <div key={i} role="row" className="absolute flex text-xs" style={{ top: 34 + (first + k) * ROW_H, height: ROW_H, width: totalW }}>
              <div className="sticky left-0 flex w-16 flex-none items-center border-b border-line bg-canvas px-2 text-ink-muted">{i + 1}</div>
              {dataset.variables.map((v, j) => {
                const c = dataset.columns[j][i];
                const miss = isMissing(v, c);
                const isSel = sel?.i === i && sel.j === j;
                const out = typeof c === "number" && ((v.validMin !== undefined && c < v.validMin) || (v.validMax !== undefined && c > v.validMax));
                if (edit && edit.i === i && edit.j === j) {
                  return <input key={j} autoFocus aria-label={`Edit ${v.name}, row ${i + 1}`} value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEdit(null); e.stopPropagation(); }} className="flex-none border border-primary px-1.5 text-xs" style={{ width: COL_W }} />;
                }
                const label = c !== null && v.valueLabels?.[String(c)];
                return (
                  <div key={j} role="gridcell" aria-selected={isSel} onClick={() => { if (isSel && editable) setEdit({ i, j, value: c === null ? "" : String(c) }); else setSel({ i, j }); }} onDoubleClick={() => editable && setEdit({ i, j, value: c === null ? "" : String(c) })}
                    title={label ? `${c} = ${label}` : undefined}
                    className={`flex flex-none items-center truncate border-b border-l border-line px-2 ${typeof c === "number" ? "justify-end tabular-nums" : ""} ${miss ? "bg-warning-bg/60 text-ink-muted" : out ? "bg-danger-bg text-danger-ink" : "text-ink"} ${isSel ? "outline outline-2 -outline-offset-2 outline-primary" : ""}`} style={{ width: COL_W }}>
                    {c === null ? "·" : label ? label : String(c)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="type-caption">Shaded cells are missing (empty or a declared missing code); red cells are outside the variable&apos;s valid range.</p>
    </div>
  );
}

