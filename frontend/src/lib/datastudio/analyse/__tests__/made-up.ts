// A made-up eye survey for the "Analyse with AI" tests: an ID and a name that must never be sent, a common yes/no outcome, a
// measurement, and the factors a results chapter looks at. Deterministic.
import type { Dataset, Variable } from "../../types";

function lcg(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296); }

export function eyeSurvey(n = 240): Dataset {
  const r = lcg(7);
  const age = Array.from({ length: n }, () => Math.round(35 + r() * 45));
  const sex = Array.from({ length: n }, () => (r() < 0.5 ? "Female" : "Male"));
  const district = Array.from({ length: n }, () => ["Kampala", "Wakiso", "Mukono"][Math.floor(r() * 3)]);
  const diabetes = age.map((a) => (r() < 0.15 + (a - 35) / 200 ? "Yes" : "No"));
  const poor = age.map((a, i) => (r() < 0.1 + (a - 35) / 120 + (diabetes[i] === "Yes" ? 0.15 : 0) ? "Yes" : "No"));
  const iop = age.map((a, i) => +(13 + (a - 35) * 0.05 + (diabetes[i] === "Yes" ? 1.5 : 0) + (r() - 0.5) * 6).toFixed(1));
  const V = (name: string, over: Partial<Variable>): Variable => ({ name, type: "string", measure: "nominal", ...over });
  return {
    variables: [V("study_id", { role: "id", label: "Study ID" }), V("full_name", { label: "Participant name" }), V("age", { type: "numeric", measure: "scale", label: "Age (years)" }), V("sex", { label: "Sex" }),
      V("district", { label: "District" }), V("diabetes", { label: "Diabetes" }), V("poor_vision", { label: "Visual impairment" }), V("iop", { type: "numeric", measure: "scale", label: "Intraocular pressure (mmHg)" })],
    columns: [Array.from({ length: n }, (_, i) => `EYE-${1000 + i}`), Array.from({ length: n }, (_, i) => `Person Number${i} Okello`), age, sex, district, diabetes, poor, iop],
  };
}
