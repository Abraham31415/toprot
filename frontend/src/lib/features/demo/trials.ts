import { runAnalysis } from "@/lib/datastudio/engine/run";
import type { AnalysisResult } from "@/lib/datastudio/engine/common";
import type { Dataset } from "@/lib/datastudio/types";
import { once } from "./once";

// Published trials, pooled by Data Studio's meta-analysis. The data are the 13 trials of the BCG vaccine against tuberculosis reviewed by
// Colditz et al. (1994), which the metafor package for R ships as dat.bcg and which Data Studio's results are tested against.

/** Study, then tuberculosis cases and people without it: vaccinated first, then not vaccinated. */
export const TRIALS: [study: string, ai: number, bi: number, ci: number, di: number][] = [
  ["Aronson 1948", 4, 119, 11, 128],
  ["Ferguson & Simes 1949", 6, 300, 29, 274],
  ["Rosenthal et al 1960", 3, 228, 11, 209],
  ["Hart & Sutherland 1977", 62, 13536, 248, 12619],
  ["Frimodt-Moller et al 1973", 33, 5036, 47, 5761],
  ["Stein & Aronson 1953", 180, 1361, 372, 1079],
  ["Vandiviere et al 1973", 8, 2537, 10, 619],
  ["TPT Madras 1980", 505, 87886, 499, 87892],
  ["Coetzee & Berjak 1968", 29, 7470, 45, 7232],
  ["Rosenthal et al 1961", 17, 1699, 65, 1600],
  ["Comstock et al 1974", 186, 50448, 141, 27197],
  ["Comstock & Webster 1969", 5, 2493, 3, 2338],
  ["Comstock et al 1976", 27, 16886, 29, 17825],
];

const number = (name: string) => ({ name, type: "numeric", measure: "scale", role: "none" });
const dataset = {
  variables: [{ name: "study", type: "string", measure: "nominal", role: "none" }, ...["e1", "n1", "e2", "n2"].map(number)],
  columns: [TRIALS.map((t) => t[0]), TRIALS.map((t) => t[1]), TRIALS.map((t) => t[1] + t[2]), TRIALS.map((t) => t[3]), TRIALS.map((t) => t[3] + t[4])],
} as unknown as Dataset;

/** The trials pooled as risk ratios with a random-effects model. */
export const demoPooled = once((): AnalysisResult => runAnalysis("meta_analysis", { study: "study", input: "binary", measure: "RR", model: "REML", e1: "e1", n1: "n1", e2: "e2", n2: "n2", conf: "0.95" }, dataset).result);
