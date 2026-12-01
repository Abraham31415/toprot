// Protocol to Data Studio mapping: which dataset column holds each protocol variable. Suggestions match names only; the researcher
// confirms every link, and nothing is saved without them.

export type MapVar = { slug: string; name: string; type: string; role: string };
export type MapDataset = { id: string; name: string; columns: { name: string; type: string }[] };
export type Suggestion = { datasetId: string; column: string; reason: "name" | "label" };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** For each protocol variable, the first dataset column whose name matches its slug or its name (ignoring case and punctuation). */
export function suggestMappings(vars: MapVar[], datasets: MapDataset[]): Map<string, Suggestion> {
  const out = new Map<string, Suggestion>();
  for (const v of vars) {
    for (const d of datasets) {
      const hit = d.columns.find((c) => norm(c.name) === norm(v.slug)) ?? d.columns.find((c) => norm(c.name) === norm(v.name));
      if (hit) { out.set(v.slug, { datasetId: d.id, column: hit.name, reason: norm(hit.name) === norm(v.slug) ? "name" : "label" }); break; }
    }
  }
  return out;
}

/** True when a saved link still points to a column that exists in the dataset's current version. */
export const mappingValid = (m: { datasetId: string; column: string }, datasets: MapDataset[]) =>
  datasets.some((d) => d.id === m.datasetId && d.columns.some((c) => c.name === m.column));
