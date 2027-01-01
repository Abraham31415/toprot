import type { Dataset } from "@/lib/datastudio/types";
import { build, eyeDrafts } from "@/lib/datastudio/prepare/build";
import { eyePairs } from "@/lib/datastudio/prepare/eyes";
import { eyesAsked, rulesTask } from "@/lib/datastudio/prepare/tasks";
import { seeded } from "./dataset";

// "Describe the column you need" on the Data Studio page: a made-up eye clinic's cataract columns, and the column the app's own code
// makes from the request below. The counts on the page are the ones the app counts.

export const EYE_REQUEST = "Cataract in either eye";

export function eyeClinic(): Dataset {
  const next = seeded(51), eye = (p: number) => { const x = next(); return x < 0.05 ? null : x < 0.05 + p ? 1 : 0; };
  const rows = Array.from({ length: 180 }, () => [eye(0.24), eye(0.2)]), labels = { 0: "No", 1: "Yes" };
  return {
    variables: [{ name: "cataract_re", label: "Cataract (right eye)", type: "numeric", measure: "nominal", valueLabels: labels }, { name: "cataract_le", label: "Cataract (left eye)", type: "numeric", measure: "nominal", valueLabels: labels }],
    columns: [0, 1].map((j) => rows.map((r) => r[j])),
  };
}

/** The request answered by the app's fixed rules, or an error if the app would no longer answer it this way. */
export function demoPrepare() {
  const d = eyeClinic();
  if (rulesTask(EYE_REQUEST, d) !== "eyes") throw new Error("The example request is no longer read as one about both eyes.");
  const asked = eyesAsked(EYE_REQUEST, eyePairs(d)), r = build(d, eyeDrafts(d, asked.pairs, asked.results)[0]);
  if (!r.ok) throw new Error(r.error);
  const col = r.built.added.columns[0];
  // One row for each way two eyes can be recorded, in the order they first appear.
  const kinds = [[1, 0], [0, 0], [0, null], [1, 1]].map(([a, b]) => d.columns[0].findIndex((x, i) => x === a && d.columns[1][i] === b));
  return { ...r.built, source: d, rows: kinds.map((i) => ({ n: i + 1, right: d.columns[0][i], left: d.columns[1][i], made: col[i] })) };
}
