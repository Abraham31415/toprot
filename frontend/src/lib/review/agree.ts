import type { ExtractionField, ExtractionValues } from "./extraction";

// Comparing two or more people's independent extractions of a study, and the agreed record they start from. Pure, for tests.

export type Copy = { reviewerId: string; values: ExtractionValues };
export type Difference = { key: string; label: string; group?: string; values: { reviewerId: string; value: string }[] };

const shown = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
/** Numbers compare as numbers (1.50 and 1.5 agree), text ignoring case and spacing. */
const norm = (v: unknown) => { const t = shown(v); const n = Number(t); return t !== "" && Number.isFinite(n) ? String(n) : t.toLowerCase().replace(/\s+/g, " "); };

/** The fields where the copies differ (a value missing from one copy counts as a difference), in form order. */
export function differences(fields: readonly ExtractionField[], copies: readonly Copy[]): Difference[] {
  if (copies.length < 2) return [];
  return fields.flatMap((f) => {
    const vals = copies.map((c) => ({ reviewerId: c.reviewerId, value: shown(c.values[f.key]) }));
    return new Set(copies.map((c) => norm(c.values[f.key]))).size > 1 ? [{ key: f.key, label: f.label, ...(f.group ? { group: f.group } : {}), values: vals }] : [];
  });
}

/** The values every copy agrees on, as the starting point of the agreed record; differing fields are left empty for the reviewers. */
export function agreedStart(fields: readonly ExtractionField[], copies: readonly Copy[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const vals = copies.map((c) => c.values[f.key]);
    if (copies.length && new Set(vals.map(norm)).size === 1) out[f.key] = shown(vals[0]);
  }
  return out;
}
