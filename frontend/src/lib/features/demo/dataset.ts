import type { Operation } from "@/lib/datastudio/transform";
import type { Cell, Dataset, Variable } from "@/lib/datastudio/types";

// The made-up study's data: 431 rows as they might come out of a Stata file, with three children entered twice and a code for
// "not answered". Every value comes from the small random number generator below with a fixed seed, so each
// build of the site gives the same children and the same results.

/** Mulberry32: a tiny seeded generator. The same seed always gives the same numbers. */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHILDREN = 428, SEED = 233;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const to = (x: number, step: number) => Math.round(x / step) * step;

export const RAW_FILE = "myopia_survey.dta";

/** The file as it is imported, before any cleaning. */
export function rawDataset(): Dataset {
  const next = seeded(SEED);
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const rows: Cell[][] = [];
  for (let i = 0; i < CHILDREN; i++) {
    const age = 9 + Math.floor(next() * 6);
    const sex = next() < 0.52 ? 1 : 2;
    const outdoors = clamp(+to(2.3 + 0.85 * normal(), 0.5).toFixed(1), 0, 5);
    const close = clamp(+to(2.6 + 0.12 * (age - 11) + 0.95 * normal(), 0.5).toFixed(1), 0.5, 6);
    const parent = next() < 0.21 ? 1 : 0;
    // Refractive error in dioptres, in the quarter steps an eye examination records.
    const error = to(0.34 - 0.1 * (age - 11.5) + 0.26 * (outdoors - 2.3) - 0.17 * (close - 2.7) - 0.42 * parent + 0.76 * normal() - (next() < 0.05 ? 1.1 : 0), 0.25);
    rows.push([i + 1, age, sex, next() < 0.021 ? -99 : outdoors, close, parent, error + 0]);
  }
  // The same child entered twice, as happens when two people type in the forms.
  for (const at of [57, 201, 344]) rows.splice(at, 0, [...rows[at - 1]]);
  const v = (name: string, label: string, more: Partial<Variable> = {}): Variable => ({ name, label, type: "numeric", measure: "scale", ...more });
  const variables: Variable[] = [
    v("child_id", "Child number", { measure: "nominal", role: "id" }),
    v("age", "Age (years)"),
    v("sex", "Sex", { measure: "nominal", valueLabels: { 1: "Girl", 2: "Boy" } }),
    v("time_outdoors", "Time outdoors (hours a day)"),
    v("close_work", "Close work (hours a day)"),
    v("parent_myopia", "Parent with myopia", { measure: "nominal", valueLabels: { 0: "No", 1: "Yes" } }),
    v("refractive_error", "Refractive error (dioptres)"),
  ];
  return { variables, columns: variables.map((_, j) => rows.map((r) => r[j])) };
}

/** The cleaning, in the app's own operations. Each entry is one saved version. */
export const CLEANING: Operation[][] = [
  [{ op: "drop_duplicates", by: ["child_id"] }],
  [{ op: "set_variable", name: "time_outdoors", patch: { missingCodes: [-99] } }],
  [
    { op: "recode", source: "refractive_error", target: "myopia", rules: [{ from: { lo: null, hi: -0.5 }, to: 1 }], otherwise: { value: 0 }, valueLabels: { 0: "No", 1: "Yes" } },
    { op: "set_variable", name: "myopia", patch: { label: "Myopia", measure: "nominal" } },
  ],
  [
    { op: "bin", name: "age", target: "age_group", breaks: [11, 13], labels: ["9 to 10", "11 to 12", "13 to 14"] },
    { op: "set_variable", name: "age_group", patch: { label: "Age group (years)" } },
  ],
];
