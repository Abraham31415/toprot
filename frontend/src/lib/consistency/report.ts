// The consistency report: rule-based cross-checks between a study's protocol, its Data Studio datasets and analyses, its manuscripts,
// references and reporting checklist. Each finding says what was compared and where to look. There is deliberately no score or
// percentage: a finding is a prompt to check something, not a grade, and nothing here approves a protocol. No AI is involved.

export type Severity = "issue" | "check" | "info";
export type Area = "protocol" | "data" | "analysis" | "manuscript" | "references" | "checklist";
export type Finding = { id: string; severity: Severity; area: Area; title: string; detail: string; href?: string };

export type ProtocolVar = { name: string; slug: string; type: "continuous" | "categorical" | "binary" | "ordinal" | "date" | "text"; role: string };
export type DatasetInfo = { id: string; name: string; rows: number; variables: { name: string; type: "numeric" | "string" | "date" }[] };
export type ConsistencyInput = {
  studyId: string;
  protocol: {
    version: number; status: string; design: string | null; sampleSize: number | null; significance: number | null;
    statisticalMethods: string | null; primaryAnalysis: string | null; variables: ProtocolVar[];
  } | null;
  datasets: DatasetInfo[];
  /** Saved, completed Data Studio analyses: method id and the confidence level used. */
  analyses: { method: string; conf: number | null; dataset: string }[];
  manuscripts: { id: string; title: string; citedIds: string[]; linkedAnalysisIds?: string[] }[];
  /** Ids of every saved, completed analysis, to check that linked tables still have a source. */
  analysisIds?: string[];
  /** Ids a manuscript may cite: the study's references and linked references (by link id). */
  referenceIds: string[];
  /** Marks on reporting checklists the researcher has started. */
  checklists: { id: string; name: string; total: number; reported: number; notApplicable: number; unsure: number }[];
  /** Explicit protocol-variable to dataset-column links, when the researcher has made them (protocol to Data Studio mapping). */
  mappings?: { slug: string; datasetId: string; column: string }[];
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: string[], max = 6) => (xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} and ${xs.length - max} more`);

/** Words in a protocol's analysis plan that name a method, and the Data Studio methods that would carry it out. */
const PLAN_METHODS: { pattern: RegExp; label: string; methods: string[] }[] = [
  { pattern: /logistic regression/i, label: "logistic regression", methods: ["logistic_regression", "associated_factors"] },
  { pattern: /linear regression|multiple regression/i, label: "linear regression", methods: ["linear_regression", "factors_continuous"] },
  { pattern: /cox|proportional hazards/i, label: "Cox regression", methods: ["cox", "hazard_ratios"] },
  { pattern: /kaplan|log-?rank/i, label: "Kaplan-Meier or log-rank", methods: ["kaplan_meier", "hazard_ratios"] },
  { pattern: /chi-?square|chi2|χ²/i, label: "chi-square test", methods: ["crosstab", "associated_factors", "prevalence_ratios"] },
  { pattern: /fisher'?s exact/i, label: "Fisher's exact test", methods: ["crosstab", "associated_factors", "prevalence_ratios"] },
  { pattern: /\bt-?test/i, label: "t-test", methods: ["ttest_ind", "ttest_paired", "ttest_one", "factors_continuous"] },
  { pattern: /\banova\b/i, label: "ANOVA", methods: ["anova_oneway", "anova_factorial", "factors_continuous"] },
  { pattern: /mann-?whitney|wilcoxon rank-?sum/i, label: "Mann-Whitney test", methods: ["mannwhitney"] },
  { pattern: /kruskal/i, label: "Kruskal-Wallis test", methods: ["kruskal"] },
  { pattern: /correlation|pearson|spearman/i, label: "correlation", methods: ["correlation"] },
  { pattern: /\bkappa\b/i, label: "kappa", methods: ["kappa"] },
  { pattern: /\broc\b|area under the curve|\bauc\b/i, label: "ROC analysis", methods: ["roc", "diagnostic_compare"] },
  { pattern: /sensitivity and specificity|diagnostic accuracy/i, label: "diagnostic accuracy", methods: ["diagnostic", "diagnostic_compare"] },
  { pattern: /poisson/i, label: "Poisson regression", methods: ["glm", "prevalence_ratios"] },
  { pattern: /mantel-?haenszel/i, label: "Mantel-Haenszel analysis", methods: ["mantel_haenszel"] },
  { pattern: /meta-?analys/i, label: "meta-analysis", methods: ["meta_analysis"] },
];

const TYPE_FITS: Record<ProtocolVar["type"], DatasetInfo["variables"][number]["type"][]> = {
  continuous: ["numeric"], binary: ["numeric", "string"], categorical: ["numeric", "string"], ordinal: ["numeric", "string"], date: ["date", "string"], text: ["string"],
};

export function consistencyReport(i: ConsistencyInput): Finding[] {
  const out: Finding[] = [];
  const add = (f: Finding) => out.push(f);
  const p = i.protocol;
  const base = `/studies/${i.studyId}`;

  // --- Protocol on its own ----------------------------------------------------------------------------------------------------------
  if (!p) {
    add({ id: "no-protocol", severity: "issue", area: "protocol", title: "No protocol yet", detail: "Start the protocol so the data, analyses and manuscript can be checked against it.", href: `${base}/protocol` });
  } else {
    const outcomes = p.variables.filter((v) => v.role === "outcome");
    if (!p.variables.length) add({ id: "no-variables", severity: "check", area: "protocol", title: "The protocol lists no variables", detail: "Add the variables you will collect, with their roles, so they can be matched to your data.", href: `${base}/protocol` });
    else if (!outcomes.length) add({ id: "no-outcome", severity: "check", area: "protocol", title: "No variable is marked as the outcome", detail: "Mark the primary outcome variable in the protocol so analyses and reporting can be checked against it.", href: `${base}/protocol` });
    if (!p.sampleSize) add({ id: "no-sample-size", severity: "check", area: "protocol", title: "No calculated sample size", detail: "The protocol has no calculated sample size, so enrolment cannot be compared with the plan.", href: `${base}/protocol` });
    if (!p.statisticalMethods?.trim() && !p.primaryAnalysis?.trim()) add({ id: "no-analysis-plan", severity: "check", area: "protocol", title: "No analysis plan", detail: "Describe the statistical methods and the primary analysis in the protocol.", href: `${base}/protocol` });
    if (p.status !== "registered" && i.manuscripts.length) add({ id: "protocol-not-locked", severity: "info", area: "protocol", title: `Protocol version ${p.version} is still a draft`, detail: "Manuscripts are being written while the protocol can still change. Lock the version you followed so the record shows what was planned.", href: `${base}/protocol` });
  }

  // --- Protocol against data ----------------------------------------------------------------------------------------------------------
  if (p && i.datasets.length) {
    const columns = new Map<string, { dataset: DatasetInfo; v: DatasetInfo["variables"][number] }[]>();
    for (const d of i.datasets) for (const v of d.variables) { const k = norm(v.name); columns.set(k, [...(columns.get(k) ?? []), { dataset: d, v }]); }
    const mapped = new Map((i.mappings ?? []).map((m) => [m.slug, m]));
    const missing: string[] = [];
    const wrongType: string[] = [];
    for (const pv of p.variables.filter((v) => v.role !== "identifier")) {
      const m = mapped.get(pv.slug);
      const hits = m
        ? i.datasets.filter((d) => d.id === m.datasetId).flatMap((d) => d.variables.filter((v) => v.name === m.column).map((v) => ({ dataset: d, v })))
        : columns.get(norm(pv.slug)) ?? columns.get(norm(pv.name)) ?? [];
      if (!hits.length) { missing.push(pv.name); continue; }
      if (!hits.some((h) => TYPE_FITS[pv.type].includes(h.v.type))) wrongType.push(`${pv.name} (${pv.type} in the protocol, ${hits[0].v.type} in "${hits[0].dataset.name}")`);
    }
    if (missing.length) add({ id: "vars-missing", severity: "check", area: "data", title: `${plural(missing.length, "protocol variable")} not found in any dataset`, detail: `No dataset column matches ${list(missing)}. Rename the column, map it to the protocol variable, or record why it was not collected.`, href: `${base}/data` });
    if (wrongType.length) add({ id: "vars-type", severity: "check", area: "data", title: `${plural(wrongType.length, "variable")} stored as a different type`, detail: `${list(wrongType, 4)}. Check the coding before analysis.`, href: `${base}/data` });
    if (p.sampleSize) {
      const largest = i.datasets.reduce((a, b) => (b.rows > a.rows ? b : a));
      if (largest.rows < p.sampleSize) add({ id: "below-sample-size", severity: "check", area: "data", title: "Fewer records than the planned sample size", detail: `The largest dataset, "${largest.name}", has ${largest.rows.toLocaleString("en-GB")} rows; the protocol planned ${p.sampleSize.toLocaleString("en-GB")}. If recruitment is finished, report the shortfall and its effect on power.`, href: `${base}/data` });
    }
  } else if (p && p.variables.length && !i.datasets.length) {
    add({ id: "no-data", severity: "info", area: "data", title: "No datasets yet", detail: "Import your data into Data Studio to check it against the protocol's variables and sample size.", href: `${base}/data` });
  }

  // --- Protocol against analyses ------------------------------------------------------------------------------------------------------
  if (p) {
    const plan = `${p.statisticalMethods ?? ""}\n${p.primaryAnalysis ?? ""}`;
    const done = new Set(i.analyses.map((a) => a.method));
    const notRun = PLAN_METHODS.filter((m) => m.pattern.test(plan) && !m.methods.some((x) => done.has(x))).map((m) => m.label);
    if (i.datasets.length && notRun.length) add({ id: "plan-not-run", severity: "check", area: "analysis", title: `${plural(notRun.length, "planned method")} with no saved analysis`, detail: `The protocol's analysis plan mentions ${list(notRun)}, but no saved Data Studio analysis uses ${notRun.length === 1 ? "it" : "them"}. Run them, or explain the change from the plan.`, href: `${base}/data` });
    if (p.significance && i.analyses.length) {
      const want = Math.round((1 - p.significance) * 1000) / 1000;
      const other = [...new Set(i.analyses.filter((a) => a.conf != null && Math.abs(a.conf - want) > 1e-9).map((a) => `${Math.round((a.conf ?? 0) * 100)}%`))];
      if (other.length) add({ id: "conf-level", severity: "check", area: "analysis", title: "Confidence level differs from the protocol", detail: `The protocol sets a significance level of ${p.significance}, which matches ${Math.round(want * 100)}% confidence intervals, but some saved analyses use ${list(other)}.`, href: `${base}/data` });
    }
  }

  // --- Manuscripts against references ---------------------------------------------------------------------------------------------------
  const known = new Set(i.referenceIds);
  const cited = new Set<string>();
  for (const m of i.manuscripts) {
    const gone = [...new Set(m.citedIds)].filter((id) => !known.has(id));
    m.citedIds.forEach((id) => cited.add(id));
    const liveAnalyses = new Set(i.analysisIds ?? []);
    const orphan = (m.linkedAnalysisIds ?? []).filter((a) => !liveAnalyses.has(a)).length;
    if (orphan) add({ id: `ms-orphan-tables-${m.id}`, severity: "issue", area: "manuscript", title: `"${m.title}" has ${plural(orphan, "linked table")} whose analysis no longer exists`, detail: "The table keeps its last numbers but can no longer be updated or traced to a saved analysis. Re-run the analysis and insert the table again.", href: `${base}/writing/${m.id}` });
    if (gone.length) add({ id: `ms-missing-refs-${m.id}`, severity: "issue", area: "manuscript", title: `"${m.title}" cites ${plural(gone.length, "reference")} that ${gone.length === 1 ? "is" : "are"} no longer saved`, detail: "These citations print as blank. Restore the reference or remove the citation.", href: `${base}/writing/${m.id}` });
  }
  if (i.manuscripts.length) {
    const uncited = i.referenceIds.filter((id) => !cited.has(id)).length;
    if (uncited) add({ id: "uncited-refs", severity: "info", area: "references", title: `${plural(uncited, "saved reference")} not cited in any manuscript`, detail: "That can be fine (background reading), but check nothing you meant to cite was missed.", href: `${base}/references` });
  }

  // --- Reporting checklists -------------------------------------------------------------------------------------------------------------
  for (const c of i.checklists) {
    const open = c.total - c.reported - c.notApplicable;
    if (open > 0) add({ id: `checklist-${c.id}`, severity: "check", area: "checklist", title: `${c.name}: ${plural(open, "item")} not yet marked as reported`, detail: `${c.reported} of ${c.total} items are marked reported and ${c.notApplicable} not applicable${c.unsure ? `; ${c.unsure} marked unsure` : ""}.`, href: `${base}/checklists?c=${c.id}` });
  }

  const order: Severity[] = ["issue", "check", "info"];
  return out.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
}
