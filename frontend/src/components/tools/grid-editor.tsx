"use client";

import type { ClipboardEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { parseGrid, serializeGrid } from "@/lib/tools/helpers";
import type { Field } from "@/lib/tools/types";

const DEFAULT_LIMITS = { minRows: 2, maxRows: 10, minCols: 2, maxCols: 10 };

/** The cells of a grid value, padded to a rectangle of at least the minimum size. */
function toCells(value: string, minRows: number, minCols: number): string[][] {
  const rows = parseGrid(value);
  const cols = Math.max(minCols, ...rows.map((r) => r.length));
  while (rows.length < minRows) rows.push([]);
  return rows.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? ""));
}

/**
 * A table of numbers that grows and shrinks, for contingency tables. Pasting a block copied from a spreadsheet fills the table
 * from the cell you paste into, adding rows and columns as needed.
 */
export function GridEditor({ field, value, onChange }: { field: Field; value: string; onChange: (next: string) => void }) {
  const lim = field.grid ?? DEFAULT_LIMITS;
  const cells = toCells(value, lim.minRows, lim.minCols);
  const nRows = cells.length, nCols = cells[0].length;
  const set = (next: string[][]) => onChange(serializeGrid(next));

  const setCell = (i: number, j: number, v: string) => set(cells.map((row, r) => (r === i ? row.map((c, k) => (k === j ? v : c)) : row)));
  const addRow = () => set([...cells, Array(nCols).fill("")]);
  const removeRow = () => set(cells.slice(0, -1));
  const addCol = () => set(cells.map((row) => [...row, ""]));
  const removeCol = () => set(cells.map((row) => row.slice(0, -1)));

  function paste(e: ClipboardEvent<HTMLInputElement>, i: number, j: number) {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return; // a single value pastes normally
    e.preventDefault();
    const block = parseGrid(text);
    const rows = Math.min(lim.maxRows, Math.max(nRows, i + block.length));
    const cols = Math.min(lim.maxCols, Math.max(nCols, j + Math.max(...block.map((r) => r.length))));
    const next = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => cells[r]?.[c] ?? ""));
    block.forEach((row, r) => row.forEach((v, c) => {
      if (i + r < rows && j + c < cols) next[i + r][j + c] = v;
    }));
    set(next);
  }

  const btn = "inline-flex items-center gap-1 rounded-md border border-navy/25 px-2.5 py-1 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="text-sm font-semibold text-navy">{field.label}</legend>
      <div className="mt-2 overflow-x-auto">
        <table className="border-separate border-spacing-1.5 text-sm">
          <thead>
            <tr>
              <td />
              {cells[0].map((_, j) => <th key={j} scope="col" className="text-center text-xs font-medium text-navy/70">Column {j + 1}</th>)}
            </tr>
          </thead>
          <tbody>
            {cells.map((row, i) => (
              <tr key={i}>
                <th scope="row" className="whitespace-nowrap pr-1 text-left text-xs font-medium text-navy/70">Row {i + 1}</th>
                {row.map((v, j) => (
                  <td key={j}>
                    <input
                      type="number" inputMode="numeric" min={0} step={1} aria-label={`Row ${i + 1}, column ${j + 1}`} value={v}
                      onChange={(e) => setCell(i, j, e.target.value)} onPaste={(e) => paste(e, i, j)}
                      className="w-20 rounded-md border border-navy/25 bg-white px-2 py-1.5 text-center text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={addRow} disabled={nRows >= lim.maxRows}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add row</button>
        <button type="button" className={btn} onClick={removeRow} disabled={nRows <= lim.minRows}><Minus className="h-3.5 w-3.5" aria-hidden="true" /> Remove row</button>
        <button type="button" className={btn} onClick={addCol} disabled={nCols >= lim.maxCols}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add column</button>
        <button type="button" className={btn} onClick={removeCol} disabled={nCols <= lim.minCols}><Minus className="h-3.5 w-3.5" aria-hidden="true" /> Remove column</button>
        <span className="self-center text-xs text-navy/60">{nRows} x {nCols} table</span>
      </div>
      {field.help && <p className="mt-2 text-xs text-navy/65">{field.help}</p>}
    </fieldset>
  );
}
