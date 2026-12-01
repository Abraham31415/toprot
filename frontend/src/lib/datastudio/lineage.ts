// Dataset compare, protocol validation and lineage. Every number here is counted from the stored data; nothing is estimated.
import { isMissing, nRows, type Cell, type Dataset, type VarType } from "./types";

// --- Compare two versions --------------------------------------------------------------------------------------------------------

export type ColumnDiff = {
  name: string;
  missingA: number; missingB: number;
  distinctA: number; distinctB: number;
  meanA: number | null; meanB: number | null;
  /** Cells that differ for rows matched by the key column (null when no key was used). */
  cellsChanged: number | null;
};
export type VersionDiff = {
  rowsA: number; rowsB: number;
  added: string[]; removed: string[];
  typeChanged: { name: string; from: VarType; to: VarType }[];
  columns: ColumnDiff[];
  key: string | null;
  rowsAdded: number | null; rowsRemoved: number | null; rowsChanged: number | null;
};

const cellKey = (c: Cell) => (c === null ? "\u0000" : typeof c === "number" ? `n:${c}` : `s:${c}`);

function summary(d: Dataset, name: string) {
  const i = d.variables.findIndex((v) => v.name === name);
  const v = d.variables[i]; const col = d.columns[i];
  let missing = 0, sum = 0, n = 0;
  const distinct = new Set<string>();
  for (const c of col) {
    if (isMissing(v, c)) { missing++; continue; }
    distinct.add(cellKey(c));
    if (v.type === "numeric" && typeof c === "number") { sum += c; n++; }
  }
  return { missing, distinct: distinct.size, mean: v.type === "numeric" && n ? sum / n : null };
}

/** A column usable as a row key in a dataset: present, never missing, all values unique. */
function uniqueKey(d: Dataset, name: string): Map<string, number> | null {
  const i = d.variables.findIndex((v) => v.name === name);
  if (i < 0) return null;
  const v = d.variables[i]; const m = new Map<string, number>();
  for (let r = 0; r < d.columns[i].length; r++) {
    const c = d.columns[i][r];
    if (isMissing(v, c)) return null;
    const k = cellKey(c);
    if (m.has(k)) return null;
    m.set(k, r);
  }
  return m;
}

/**
 * Compares version A (older) with version B (newer). Rows are matched on `key` when given, otherwise on the first shared column whose
 * role is "id" and whose values are unique and complete in both versions. Without a usable key only column summaries are compared.
 */
export function compareDatasets(a: Dataset, b: Dataset, key?: string | null): VersionDiff {
  const namesA = a.variables.map((v) => v.name), namesB = b.variables.map((v) => v.name);
  const shared = namesA.filter((n) => namesB.includes(n));
  const typeChanged = shared.flatMap((n) => {
    const from = a.variables.find((v) => v.name === n)!.type, to = b.variables.find((v) => v.name === n)!.type;
    return from === to ? [] : [{ name: n, from, to }];
  });

  const candidates = key ? [key] : shared.filter((n) => a.variables.find((v) => v.name === n)?.role === "id" || b.variables.find((v) => v.name === n)?.role === "id");
  let used: string | null = null, ka: Map<string, number> | null = null, kb: Map<string, number> | null = null;
  for (const c of candidates) {
    if (!shared.includes(c)) continue;
    const x = uniqueKey(a, c), y = uniqueKey(b, c);
    if (x && y) { used = c; ka = x; kb = y; break; }
  }

  let rowsAdded: number | null = null, rowsRemoved: number | null = null, rowsChanged: number | null = null;
  const changedByCol = new Map<string, number>();
  if (used && ka && kb) {
    rowsAdded = [...kb.keys()].filter((k) => !ka!.has(k)).length;
    rowsRemoved = [...ka.keys()].filter((k) => !kb!.has(k)).length;
    rowsChanged = 0;
    const cols = shared.filter((n) => n !== used).map((n) => ({ n, ia: namesA.indexOf(n), ib: namesB.indexOf(n) }));
    for (const [k, ra] of ka) {
      const rb = kb.get(k);
      if (rb === undefined) continue;
      let any = false;
      for (const c of cols) {
        if (cellKey(a.columns[c.ia][ra]) !== cellKey(b.columns[c.ib][rb])) { any = true; changedByCol.set(c.n, (changedByCol.get(c.n) ?? 0) + 1); }
      }
      if (any) rowsChanged++;
    }
  }

  const columns: ColumnDiff[] = shared.map((n) => {
    const sa = summary(a, n), sb = summary(b, n);
    return { name: n, missingA: sa.missing, missingB: sb.missing, distinctA: sa.distinct, distinctB: sb.distinct, meanA: sa.mean, meanB: sb.mean, cellsChanged: used ? (n === used ? 0 : changedByCol.get(n) ?? 0) : null };
  });

  return {
    rowsA: nRows(a), rowsB: nRows(b),
    added: namesB.filter((n) => !namesA.includes(n)), removed: namesA.filter((n) => !namesB.includes(n)),
    typeChanged, columns, key: used, rowsAdded, rowsRemoved, rowsChanged,
  };
}

// --- Validate against the protocol ----------------------------------------------------------------------------------------------

export type ProtocolVariable = { slug: string; name: string; type: "continuous" | "categorical" | "binary" | "ordinal" | "date" | "text"; role: string; valueLabels?: Record<string, string> | null };
export type ValidationRow = { slug: string; name: string; column: string; status: "ok" | "check" | "issue"; notes: string[]; missing: number; n: number };
export type Validation = { rows: ValidationRow[]; unmapped: { slug: string; name: string }[] };

const FITS: Record<ProtocolVariable["type"], VarType[]> = {
  continuous: ["numeric"], binary: ["numeric", "string"], categorical: ["numeric", "string"], ordinal: ["numeric", "string"], date: ["date", "string"], text: ["string"],
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;
const plural = (n: number, w: string) => `${n.toLocaleString("en-GB")} ${w}${n === 1 ? "" : "s"}`;

/**
 * Checks one dataset version against the protocol variables mapped to it. Rule-based only: it reports what does not match the protocol
 * and leaves the judgement to the researcher.
 */
export function validateAgainstProtocol(vars: ProtocolVariable[], mappings: { slug: string; column: string }[], d: Dataset): Validation {
  const bySlug = new Map(mappings.map((m) => [m.slug, m.column]));
  const rows: ValidationRow[] = [];
  const n = nRows(d);
  for (const pv of vars) {
    const column = bySlug.get(pv.slug);
    if (!column) continue;
    const i = d.variables.findIndex((v) => v.name === column);
    if (i < 0) { rows.push({ slug: pv.slug, name: pv.name, column, status: "issue", notes: [`Column "${column}" is not in this version.`], missing: 0, n }); continue; }
    const v = d.variables[i]; const col = d.columns[i];
    const notes: string[] = []; let status: ValidationRow["status"] = "ok";
    const flag = (s: "check" | "issue", t: string) => { notes.push(t); if (s === "issue" || status === "ok") status = s; };
    const present = col.filter((c) => !isMissing(v, c));
    const missing = n - present.length;

    if (!FITS[pv.type].includes(v.type)) flag("issue", `The protocol defines a ${pv.type} variable, but the column holds ${v.type} values.`);
    if (n > 0 && missing === n) flag("issue", "Every value is missing.");
    else if (missing > 0) flag("check", `${plural(missing, "value")} missing (${((100 * missing) / n).toFixed(1)}%).`);

    const distinct = new Set(present.map((c) => String(c)));
    if (pv.type === "binary" && distinct.size > 2) flag("issue", `A binary variable should have two values; this column has ${distinct.size}.`);
    const codes = pv.valueLabels && Object.keys(pv.valueLabels).length ? new Set(Object.keys(pv.valueLabels)) : null;
    if (codes && (pv.type === "categorical" || pv.type === "ordinal" || pv.type === "binary")) {
      const unknown = [...distinct].filter((x) => !codes.has(x));
      if (unknown.length) flag("check", `${plural(unknown.length, "value")} not among the protocol's codes: ${unknown.slice(0, 5).map((x) => `"${x}"`).join(", ")}${unknown.length > 5 ? " and others" : ""}.`);
    }
    if (pv.type === "continuous" && v.type === "numeric" && (v.validMin != null || v.validMax != null)) {
      const out = present.filter((c) => typeof c === "number" && ((v.validMin != null && c < v.validMin) || (v.validMax != null && c > v.validMax))).length;
      if (out) flag("check", `${plural(out, "value")} outside the valid range set for the column (${v.validMin ?? "no minimum"} to ${v.validMax ?? "no maximum"}).`);
    }
    if (pv.type === "date" && v.type === "string") {
      const bad = present.filter((c) => !ISO_DATE.test(String(c))).length;
      if (bad) flag("check", `${plural(bad, "value")} not written as a date (YYYY-MM-DD).`);
    }
    rows.push({ slug: pv.slug, name: pv.name, column, status, notes, missing, n });
  }
  const unmapped = vars.filter((pv) => !bySlug.has(pv.slug)).map((pv) => ({ slug: pv.slug, name: pv.name }));
  return { rows, unmapped };
}

// --- Lineage ------------------------------------------------------------------------------------------------------------------------

export type LineageVersion = { id: string; datasetId: string; versionNo: number; parentId: string | null; description: string; createdAt: string; rows: number; cols: number };
export type LineageLink = { id: string; sourceVersionId: string; targetVersionId: string; relation: string; note: string };
export type LineageEntry = LineageVersion & {
  /** Versions of other datasets this version was made from. */
  from: { link: LineageLink; version: LineageVersion | null }[];
  /** Versions of other datasets made from this version. */
  to: { link: LineageLink; version: LineageVersion | null }[];
};

export const RELATION_LABEL: Record<string, string> = {
  merged_from: "Merged from", appended_from: "Appended from", subset_of: "Subset of", recoded_from: "Recoded from", derived_from: "Derived from",
};

/** One dataset's versions, newest first, each with its links to versions of other datasets. `others` resolves the linked versions. */
export function buildLineage(datasetId: string, versions: LineageVersion[], links: LineageLink[], others: LineageVersion[]): LineageEntry[] {
  const all = new Map([...versions, ...others].map((v) => [v.id, v]));
  return versions.filter((v) => v.datasetId === datasetId).sort((x, y) => y.versionNo - x.versionNo).map((v) => ({
    ...v,
    from: links.filter((l) => l.targetVersionId === v.id).map((link) => ({ link, version: all.get(link.sourceVersionId) ?? null })),
    to: links.filter((l) => l.sourceVersionId === v.id).map((link) => ({ link, version: all.get(link.targetVersionId) ?? null })),
  }));
}
