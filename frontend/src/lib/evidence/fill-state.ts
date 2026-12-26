// Per-row state for "Fill this row from the PDF" on the evidence table. Each row keeps its own entry, so tapping Fill on one row shows
// only that row as reading, the other rows stay usable, and a fill started on another row never throws away a result already paid for.

export type RowFill<R> = { busy: boolean; error?: string; result?: R; used: Set<string> };
export type RowFills<R> = Record<string, RowFill<R>>;

/** Start reading for one row. Other rows are left exactly as they are. */
export function startRowFill<R>(fills: RowFills<R>, rowId: string): RowFills<R> {
  return { ...fills, [rowId]: { busy: true, used: new Set() } };
}

/** Store what came back for one row. Ignored if that row's panel was closed while it was reading. */
export function finishRowFill<R>(fills: RowFills<R>, rowId: string, outcome: { ok: true; result: R } | { ok: false; error: string }): RowFills<R> {
  const f = fills[rowId];
  if (!f) return fills;
  return { ...fills, [rowId]: outcome.ok ? { ...f, busy: false, result: outcome.result } : { ...f, busy: false, error: outcome.error } };
}

/** Mark one suggested column as used on one row. */
export function markRowFillUsed<R>(fills: RowFills<R>, rowId: string, column: string): RowFills<R> {
  const f = fills[rowId];
  if (!f) return fills;
  return { ...fills, [rowId]: { ...f, used: new Set(f.used).add(column) } };
}

/** Close one row's panel. */
export function closeRowFill<R>(fills: RowFills<R>, rowId: string): RowFills<R> {
  if (!(rowId in fills)) return fills;
  const next = { ...fills };
  delete next[rowId];
  return next;
}
