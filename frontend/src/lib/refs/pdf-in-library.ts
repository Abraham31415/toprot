import { normalizeDoi } from "./model";

/**
 * For each reference, the id of a PDF in the user's own library that belongs to it: one linked to that reference, or else one
 * with the same DOI. Used so the references list can say "PDF in your library" instead of offering to save it again.
 */
export function pdfsForReferences(
  refs: { id: string; doi?: string | null }[],
  docs: { id: string; reference_id?: string | null; doi?: string | null }[],
): Record<string, string> {
  const byRef = new Map<string, string>(), byDoi = new Map<string, string>();
  for (const d of docs) {
    if (d.reference_id && !byRef.has(d.reference_id)) byRef.set(d.reference_id, d.id);
    const doi = normalizeDoi(d.doi);
    if (doi && !byDoi.has(doi)) byDoi.set(doi, d.id);
  }
  const out: Record<string, string> = {};
  for (const r of refs) {
    const hit = byRef.get(r.id) ?? (normalizeDoi(r.doi) ? byDoi.get(normalizeDoi(r.doi)!) : undefined);
    if (hit) out[r.id] = hit;
  }
  return out;
}
