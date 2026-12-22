// Applying saved cleaning steps again to a dataset that gained rows (reorganisation plan follow-up: live form datasets).
//
// A form's dataset is rebuilt from its responses each time new ones come in. The cleaning steps saved on top of the previous
// rebuild are then applied again, in order, to the new responses, so recodes, computed variables and edits are kept. Most steps
// work on whole variables and simply run again. Steps that name rows by position (cell edits, deleted rows) are moved to the same
// records by their record number, because new or removed responses shift positions. Pure, for tests.

import { apply, OP_LABEL, type Operation } from "./transform";
import { colIndex, DataError, nRows, type Cell, type Dataset } from "./types";

/** The variable that names each record in a form's dataset (lib/data-collection/to-dataset.ts). */
export const RECORD_KEY = "record_id";

export type ReplayResult = { dataset: Dataset; operations: Operation[]; summaries: string[] };

/**
 * Applies `ops`, saved on top of `oldBase`, to `newBase`. Both bases must hold the record key. Throws a DataError naming the step
 * when a step cannot be placed on the new data, so nothing half-done is saved.
 */
export function replayCleaning(oldBase: Dataset, newBase: Dataset, ops: Operation[]): ReplayResult {
  let key = RECORD_KEY;
  if (!has(oldBase, key) || !has(newBase, key)) throw new DataError("The responses have no record number, so the cleaning steps cannot be matched to records.");
  let oldD = oldBase, newD = newBase;
  const out: Operation[] = [], summaries: string[] = [];
  ops.forEach((op, i) => {
    const step = `Step ${i + 1} (${OP_LABEL[op.op]})`;
    let moved: Operation | null = op;
    if (op.op === "set_cells" || op.op === "delete_rows") {
      if (!has(oldD, key) || !has(newD, key)) throw new DataError(`${step} edits rows by position, but the record number variable was removed before it.`);
      const toNew = rowMap(oldD, newD, key, step);
      if (op.op === "set_cells") {
        // An edit to a record that is no longer in the responses (deleted or voided) is dropped: there is nothing to edit.
        const edits = op.edits.flatMap((e) => { const r = toNew(e.row); return r === null ? [] : [{ ...e, row: r }]; });
        moved = edits.length ? { ...op, edits } : null;
      } else {
        const rows = op.rows.flatMap((r) => { const m = toNew(r); return m === null ? [] : [m]; });
        moved = rows.length ? { ...op, rows } : null;
      }
    } else if (op.op === "insert_rows") {
      throw new DataError(`${step} added blank rows by position, which cannot be placed among new responses. Enter those records in the form instead.`);
    }
    try { oldD = apply(oldD, op).dataset; } catch (e) { throw new DataError(`${step} no longer applies to the earlier data: ${(e as Error).message}`); }
    if (moved) {
      let r;
      try { r = apply(newD, moved); } catch (e) { throw new DataError(`${step} could not be applied to the new responses: ${(e as Error).message}`); }
      newD = r.dataset; out.push(moved); summaries.push(r.summary);
    }
    if (op.op === "rename" && op.from === key) key = op.to;
  });
  return { dataset: newD, operations: out, summaries };
}

const has = (d: Dataset, name: string) => d.variables.some((v) => v.name === name);

/** Maps a row position in the old data to the row with the same record in the new data, or null when that record is gone. */
function rowMap(oldD: Dataset, newD: Dataset, key: string, step: string): (row: number) => number | null {
  const ko = oldD.columns[colIndex(oldD, key)], kn = newD.columns[colIndex(newD, key)];
  const where = new Map<string, number>();
  for (let i = 0; i < nRows(newD); i++) {
    const k = id(kn[i]);
    if (k === null) continue;
    if (where.has(k)) throw new DataError(`${step} edits rows by position, but record number ${k} appears on more than one row at that point.`);
    where.set(k, i);
  }
  return (row) => {
    if (row >= ko.length) throw new DataError(`${step} names row ${row + 1}, which the earlier data did not have.`);
    const k = id(ko[row]);
    if (k === null) throw new DataError(`${step} edits a row with no record number.`);
    return where.get(k) ?? null;
  };
}

const id = (c: Cell): string | null => (c === null || c === undefined || c === "" ? null : String(c));

/** Whether a saved version is a rebuild from form responses (the base that cleaning steps sit on). */
export function isFormBase(v: { operations: unknown[]; change_description: string; import_report?: unknown }): boolean {
  const rep = v.import_report as { source?: string } | null | undefined;
  if (rep && rep.source === "form") return true;
  return v.operations.length === 0 && /^\d+ responses? from the form /.test(v.change_description);
}

/**
 * The cleaning steps saved since the dataset was last rebuilt from its form, oldest first, and that rebuild. `chain` is the current
 * version followed by its ancestors. Returns null for the steps when a version in between was not made by cleaning steps (a restore
 * or a combine), since those cannot be applied again step by step.
 */
export function stepsSinceBase<V extends { id: string; operations: Operation[]; change_description: string; import_report?: unknown }>(chain: V[]): { base: V | null; steps: Operation[] | null } {
  const lists: Operation[][] = [];
  for (const v of chain) {
    if (isFormBase(v)) return { base: v, steps: lists.reverse().flat() };
    if (!v.operations.length) return { base: null, steps: null };
    lists.push(v.operations);
  }
  return { base: null, steps: null };
}
