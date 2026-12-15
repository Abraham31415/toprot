import { asType, choicesFor, normalizeRows, type QRow } from "./questionnaire";

// Editing operations for the questionnaire editor. Pure: each takes the rows and returns new rows, so they are tested here and
// the component only keeps them in state. Skip logic refers to questions by id, so moving a question never changes what a
// condition points at; a move that would put a question above the question it depends on is refused instead.

export type ERow = QRow & { id: string };

export const blankRow = (id: string, section = ""): ERow => ({ id, section, text: "", type: "single", options: "", required: "yes", unit: "" });

/** A new id that is not already used. */
export function freshId(taken: Iterable<string>, random: () => string = () => Math.random().toString(36).slice(2, 10)): string {
  const used = new Set(taken);
  let id = `q_${random()}`;
  while (used.has(id)) id = `q_${random()}`;
  return id;
}

/** Rows from a tool input, with ids and skip logic by id. Unreadable input gives no rows. */
export function readRows(value: string): ERow[] {
  let data: unknown;
  try { data = JSON.parse(value); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const rows: QRow[] = data.filter((r) => r && typeof r === "object").map((r: Record<string, unknown>) => {
    const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
    return { id: s("id"), section: s("section"), text: s("text"), type: s("type") || "single", options: s("options"), required: s("required") || "yes", unit: s("unit"), showIf: s("showIf"), showIfId: s("showIfId"), showIfValue: s("showIfValue"), min: s("min"), max: s("max"), dk: s("dk"), refused: s("refused"), other: s("other"), scale: s("scale"), points: s("points") };
  });
  const n = normalizeRows(rows);
  // An old "3 = Yes" that cannot be read stays as written, so the build reports it.
  return n.ok ? n.rows : rows.map((r, i) => ({ ...r, id: r.id || `r${i + 1}` }));
}

/** Drops empty optional keys so the stored JSON stays small. */
export function writeRows(rows: ERow[]): string {
  return JSON.stringify(rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => v !== "" || ["section", "text", "type", "options", "required", "unit"].includes(k)))));
}

/** Can row i swap with the row below it? Not if the row below depends on it. */
export const canMoveDown = (rows: ERow[], i: number) => i >= 0 && i < rows.length - 1 && rows[i + 1].showIfId !== rows[i].id;
export const canMoveUp = (rows: ERow[], i: number) => canMoveDown(rows, i - 1);

export function move(rows: ERow[], i: number, dir: -1 | 1): ERow[] {
  const a = dir === -1 ? i - 1 : i;
  if (!canMoveDown(rows, a)) return rows;
  const next = rows.slice();
  [next[a], next[a + 1]] = [next[a + 1], next[a]];
  return next;
}

/** A copy placed just below, with a new id. It keeps the original's condition; nothing depends on the copy. */
export function duplicate(rows: ERow[], i: number, id: string): ERow[] {
  const next = rows.slice();
  next.splice(i + 1, 0, { ...rows[i], id });
  return next;
}

/** Removes a row. Questions that depended on it are asked always; their numbers (1-based, among written questions) are returned. */
export function remove(rows: ERow[], i: number): { rows: ERow[]; freed: number[] } {
  const gone = rows[i];
  const freed: number[] = [];
  const kept = rows.filter((_, j) => j !== i);
  const next = kept.map((r) => (r.showIfId === gone.id ? { ...r, showIfId: "", showIfValue: "" } : r));
  numbers(next).forEach((n, j) => { if (n && kept[j].showIfId === gone.id) freed.push(n); });
  return { rows: next, freed };
}

/** The number each row will have on the form: written questions only, notes unnumbered (0). */
export function numbers(rows: ERow[]): number[] {
  let n = 0;
  return rows.map((r) => (r.text.trim() && asType(r.type) !== "note" ? ++n : 0));
}

/** Earlier rows a row's skip logic can point at: written questions that have answer options. */
export function conditionSources(rows: ERow[], i: number): { id: string; n: number; text: string; answers: string[] }[] {
  const nums = numbers(rows);
  return rows.slice(0, i).flatMap((r, j) => {
    const answers = choicesFor(r).map(([, l]) => l);
    return nums[j] && answers.length ? [{ id: r.id, n: nums[j], text: r.text.trim(), answers }] : [];
  });
}

/** Adds a block's rows at the end with new ids, keeping skip logic inside the block pointing at the block's own rows. */
export function insertBlock(rows: ERow[], block: ERow[], makeId: (taken: Set<string>) => string): ERow[] {
  const taken = new Set(rows.map((r) => r.id));
  const map = new Map<string, string>();
  for (const r of block) { const id = makeId(taken); taken.add(id); map.set(r.id, id); }
  return [...rows, ...block.map((r) => ({ ...r, id: map.get(r.id)!, showIfId: r.showIfId ? map.get(r.showIfId) ?? "" : "" }))];
}
