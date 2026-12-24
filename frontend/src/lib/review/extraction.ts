import { sanitizeName, VALID_NAME, type Dataset, type Variable } from "@/lib/datastudio/types";

// Data extraction forms for reviews. A form is a list of fields; each included study gets one set of values. The data become a Data
// Studio dataset with one row per study, so a meta-analysis can use them without typing them again. Pure, for tests.

export type FieldType = "text" | "long_text" | "number" | "integer" | "choice" | "yes_no";
export type ExtractionField = {
  /** The column name in the dataset: letters, digits, underscore and dot. */
  key: string;
  label: string;
  type: FieldType;
  /** Choices, for a choice field. */
  options?: string[];
  help?: string;
  /** A heading the field sits under on the form, such as "Group 1". */
  group?: string;
};
export type ExtractionValues = Record<string, string | number | null>;

export const FIELD_TYPES: readonly { id: FieldType; label: string }[] = [
  { id: "text", label: "Short text" }, { id: "long_text", label: "Long text" }, { id: "number", label: "Number" },
  { id: "integer", label: "Whole number" }, { id: "choice", label: "Choice" }, { id: "yes_no", label: "Yes or no" },
];
const TYPE_IDS = new Set(FIELD_TYPES.map((t) => t.id));

/** Columns every dataset starts with, so they cannot be used as field names. */
export const RESERVED_KEYS = ["study", "year", "yi", "se_yi"];
export const MAX_FIELDS = 150;

const s = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** A field list as sent by the browser, cleaned: known types, valid unique names, at most MAX_FIELDS. */
export function cleanFields(raw: unknown): { ok: true; fields: ExtractionField[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "The form could not be read." };
  if (raw.length > MAX_FIELDS) return { ok: false, error: `A form can have up to ${MAX_FIELDS} fields.` };
  const seen = new Set<string>();
  const out: ExtractionField[] = [];
  for (const [i, f] of raw.entries()) {
    const o = (f ?? {}) as Record<string, unknown>;
    const label = s(o.label, 200);
    if (!label) return { ok: false, error: `Field ${i + 1} needs a name.` };
    const type = TYPE_IDS.has(o.type as FieldType) ? (o.type as FieldType) : "text";
    const key = sanitizeName(s(o.key, 64) || label.toLowerCase(), `field_${i + 1}`).toLowerCase();
    if (!VALID_NAME.test(key)) return { ok: false, error: `"${label}" needs a column name made of letters, digits and underscores.` };
    if (RESERVED_KEYS.includes(key)) return { ok: false, error: `The column name "${key}" is used by the dataset itself. Choose another for "${label}".` };
    if (seen.has(key)) return { ok: false, error: `Two fields use the column name "${key}". Give one of them another name.` };
    seen.add(key);
    const field: ExtractionField = { key, label, type };
    if (type === "choice") {
      const options = [...new Set((Array.isArray(o.options) ? o.options : []).map((x) => s(x, 120)).filter(Boolean))].slice(0, 30);
      if (options.length < 2) return { ok: false, error: `"${label}" is a choice, so it needs at least two choices.` };
      field.options = options;
    }
    const help = s(o.help, 300); if (help) field.help = help;
    const group = s(o.group, 80); if (group) field.group = group;
    out.push(field);
  }
  return { ok: true, fields: out };
}

/** One study's values, cleaned against the form: numbers must be numbers, choices one of the choices. Unknown keys are dropped. */
export function cleanValues(fields: readonly ExtractionField[], raw: unknown): { ok: true; values: ExtractionValues } | { ok: false; error: string } {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: ExtractionValues = {};
  for (const f of fields) {
    const v = o[f.key];
    if (v === null || v === undefined || (typeof v === "string" && !v.trim())) continue;
    if (f.type === "number" || f.type === "integer") {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").trim());
      if (!Number.isFinite(n)) return { ok: false, error: `"${f.label}" must be a number.` };
      if (f.type === "integer" && !Number.isInteger(n)) return { ok: false, error: `"${f.label}" must be a whole number.` };
      out[f.key] = n;
    } else if (f.type === "choice") {
      const t = s(v, 120);
      if (!f.options?.includes(t)) return { ok: false, error: `"${f.label}" must be one of its choices.` };
      out[f.key] = t;
    } else if (f.type === "yes_no") {
      const t = s(v, 3).toLowerCase();
      if (t !== "yes" && t !== "no") return { ok: false, error: `"${f.label}" must be Yes or No.` };
      out[f.key] = t;
    } else {
      out[f.key] = String(v).trim().slice(0, f.type === "long_text" ? 4000 : 500);
    }
  }
  return { ok: true, values: out };
}

/** How many of the form's fields a study has filled. */
export function filledCount(fields: readonly ExtractionField[], values: ExtractionValues): number {
  return fields.filter((f) => values[f.key] !== undefined && values[f.key] !== null && values[f.key] !== "").length;
}

// ---- Templates ----

export type Template = { id: string; name: string; use: string; fields: ExtractionField[] };

const choice = (key: string, label: string, options: string[], help?: string): ExtractionField => ({ key, label, type: "choice", options, ...(help ? { help } : {}) });
const f = (key: string, label: string, type: FieldType, extra: Partial<ExtractionField> = {}): ExtractionField => ({ key, label, type, ...extra });

export const TEMPLATES: readonly Template[] = [
  {
    id: "characteristics", name: "Study characteristics", use: "Any review: the table of included studies.",
    fields: [
      f("country", "Country", "text"),
      f("setting", "Setting", "text", { help: "For example a tertiary hospital eye clinic, or a community survey." }),
      choice("design", "Study design", ["Randomised controlled trial", "Non-randomised trial", "Cohort", "Case-control", "Cross-sectional", "Case series", "Diagnostic accuracy", "Qualitative", "Other"]),
      f("sample_size", "Sample size", "integer", { help: "Participants analysed." }),
      f("population", "Population", "long_text", { help: "Who was studied: age, sex, condition, how they were recruited." }),
      f("intervention_exposure", "Intervention or exposure", "long_text"),
      f("comparator", "Comparator", "text"),
      f("outcomes_measured", "Outcomes measured", "long_text", { help: "Each outcome and how it was measured." }),
      f("follow_up", "Follow-up", "text"),
      f("funding", "Funding and conflicts of interest", "text"),
    ],
  },
  {
    id: "binary", name: "Two groups, event counts", use: "Meta-analysis of an odds ratio, risk ratio or risk difference.",
    fields: [
      f("outcome", "Outcome", "text", { help: "The outcome these counts are for, with its time point." }),
      f("group1", "Group 1 (intervention or exposed)", "text", { group: "Group 1" }),
      f("e1", "Events in group 1", "integer", { group: "Group 1" }),
      f("n1", "Participants in group 1", "integer", { group: "Group 1" }),
      f("group2", "Group 2 (control or unexposed)", "text", { group: "Group 2" }),
      f("e2", "Events in group 2", "integer", { group: "Group 2" }),
      f("n2", "Participants in group 2", "integer", { group: "Group 2" }),
    ],
  },
  {
    id: "continuous", name: "Two groups, means and SDs", use: "Meta-analysis of a mean difference or standardised mean difference.",
    fields: [
      f("outcome", "Outcome", "text", { help: "The outcome, its unit and time point." }),
      f("group1", "Group 1 (intervention or exposed)", "text", { group: "Group 1" }),
      f("m1", "Mean in group 1", "number", { group: "Group 1" }),
      f("sd1", "SD in group 1", "number", { group: "Group 1", help: "A standard deviation, not a standard error." }),
      f("n1", "Participants in group 1", "integer", { group: "Group 1" }),
      f("group2", "Group 2 (control or unexposed)", "text", { group: "Group 2" }),
      f("m2", "Mean in group 2", "number", { group: "Group 2" }),
      f("sd2", "SD in group 2", "number", { group: "Group 2", help: "A standard deviation, not a standard error." }),
      f("n2", "Participants in group 2", "integer", { group: "Group 2" }),
    ],
  },
  {
    id: "effect", name: "Effect estimate with 95% CI", use: "Meta-analysis of reported (often adjusted) estimates: odds, risk or hazard ratios, or differences.",
    fields: [
      f("outcome", "Outcome", "text"),
      choice("measure", "Measure", ["Odds ratio", "Risk ratio", "Hazard ratio", "Mean difference", "Other difference"], "Ratios are pooled on the log scale."),
      f("effect", "Estimate", "number", { group: "Estimate" }),
      f("ci_lower", "95% CI lower limit", "number", { group: "Estimate" }),
      f("ci_upper", "95% CI upper limit", "number", { group: "Estimate" }),
      choice("adjusted", "Adjusted estimate", ["Adjusted", "Unadjusted"]),
      f("adjusted_for", "Adjusted for", "text"),
    ],
  },
  {
    id: "prevalence", name: "Prevalence (one group)", use: "Reviews of how common a condition is; pooled in Data Studio as cases out of a total.",
    fields: [
      f("condition", "Condition and case definition", "text"),
      f("cases", "Cases", "integer"),
      f("total", "Participants examined", "integer"),
      f("age_group", "Age group", "text"),
    ],
  },
  {
    id: "charting", name: "Scoping review charting (JBI)", use: "Charting the evidence in a scoping review, after the JBI Manual for Evidence Synthesis.",
    fields: [
      f("country", "Country of origin", "text"),
      f("aims", "Aims or purpose", "long_text"),
      f("population", "Population and sample size", "long_text"),
      f("methodology", "Methodology or methods", "text"),
      f("concept", "Concept", "long_text", { help: "The concept of your review question, as this source addresses it." }),
      f("context", "Context", "long_text", { help: "The setting, as your review question defines it." }),
      f("intervention", "Intervention, comparator and duration (if any)", "long_text"),
      f("outcomes", "Outcomes and how they were measured (if any)", "long_text"),
      f("key_findings", "Key findings that relate to the review question", "long_text"),
    ],
  },
];

/** The form with a template's fields added, skipping any whose column name the form already has. */
export function addTemplate(fields: readonly ExtractionField[], templateId: string): { fields: ExtractionField[]; added: number; skipped: number } {
  const t = TEMPLATES.find((x) => x.id === templateId);
  if (!t) return { fields: [...fields], added: 0, skipped: 0 };
  const have = new Set(fields.map((x) => x.key));
  const add = t.fields.filter((x) => !have.has(x.key));
  return { fields: [...fields, ...add.map((x) => ({ ...x, ...(x.options ? { options: [...x.options] } : {}) }))], added: add.length, skipped: t.fields.length - add.length };
}

/** A new field's column name from its label, unique within the form. */
export function keyFor(label: string, taken: readonly string[]): string {
  const base = sanitizeName(label.toLowerCase(), "field").toLowerCase().slice(0, 56);
  const used = new Set([...taken, ...RESERVED_KEYS]);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}_${i}`)) return `${base}_${i}`;
}

// ---- Dataset ----

export type ExtractedStudy = { label: string; year: number | null; values: ExtractionValues };

const RATIO = new Set(["Odds ratio", "Risk ratio", "Hazard ratio"]);
const Z95 = 1.959963984540054;

/**
 * The effect on the analysis scale and its standard error from an estimate and its 95% CI: for a ratio, log(estimate) and
 * (log(upper) - log(lower)) / (2 x 1.96); for a difference, the estimate and (upper - lower) / (2 x 1.96). Null when the numbers
 * cannot give one (a missing value, a ratio at or below zero, or limits the wrong way round).
 */
export function effectFromCi(measure: string | null, est: number | null, lo: number | null, hi: number | null): { yi: number; se: number } | null {
  if (est === null || lo === null || hi === null || !(hi > lo) || est < lo || est > hi) return null;
  if (RATIO.has(measure ?? "")) {
    if (!(lo > 0)) return null;
    return { yi: Math.log(est), se: (Math.log(hi) - Math.log(lo)) / (2 * Z95) };
  }
  if (!measure) return null;
  return { yi: est, se: (hi - lo) / (2 * Z95) };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * One row per study: study (author and year), year, then one column per field in form order. A form with the effect template's fields
 * also gets yi and se_yi (the effect on the analysis scale and its standard error), ready for a meta-analysis of effect estimates.
 */
export function extractionDataset(fields: readonly ExtractionField[], studies: readonly ExtractedStudy[]): Dataset {
  const variables: Variable[] = [
    { name: "study", label: "Study", type: "string", measure: "nominal", role: "id" },
    { name: "year", label: "Year of publication", type: "numeric", measure: "scale", decimals: 0 },
  ];
  const columns: (string | number | null)[][] = [studies.map((x) => x.label), studies.map((x) => x.year)];
  for (const fl of fields) {
    if (fl.type === "number" || fl.type === "integer") {
      variables.push({ name: fl.key, label: fl.label, type: "numeric", measure: "scale", ...(fl.type === "integer" ? { decimals: 0 } : {}) });
      columns.push(studies.map((x) => num(x.values[fl.key])));
    } else if (fl.type === "yes_no") {
      variables.push({ name: fl.key, label: fl.label, type: "numeric", measure: "nominal", valueLabels: { "1": "Yes", "0": "No" } });
      columns.push(studies.map((x) => (x.values[fl.key] === "yes" ? 1 : x.values[fl.key] === "no" ? 0 : null)));
    } else {
      variables.push({ name: fl.key, label: fl.label, type: "string", measure: "nominal" });
      columns.push(studies.map((x) => { const v = x.values[fl.key]; return v === undefined || v === null || v === "" ? null : String(v); }));
    }
  }
  const keys = new Set(fields.map((x) => x.key));
  if (["effect", "ci_lower", "ci_upper", "measure"].every((k) => keys.has(k))) {
    const fx = studies.map((x) => effectFromCi(typeof x.values.measure === "string" ? x.values.measure : null, num(x.values.effect), num(x.values.ci_lower), num(x.values.ci_upper)));
    variables.push({ name: "yi", label: "Effect on the analysis scale (log for ratios), from the estimate", type: "numeric", measure: "scale" });
    variables.push({ name: "se_yi", label: "Standard error of yi, from the 95% CI", type: "numeric", measure: "scale" });
    columns.push(fx.map((e) => e?.yi ?? null), fx.map((e) => e?.se ?? null));
  }
  return { variables, columns };
}

/** The extracted data as CSV text, one row per study, for an appendix or another program. */
export function extractionCsvRows(fields: readonly ExtractionField[], studies: readonly ExtractedStudy[]): { header: string[]; rows: string[][] } {
  return {
    header: ["Study", "Year", ...fields.map((x) => x.label)],
    rows: studies.map((st) => [st.label, st.year === null ? "" : String(st.year), ...fields.map((x) => { const v = st.values[x.key]; return v === undefined || v === null ? "" : String(v); })]),
  };
}
