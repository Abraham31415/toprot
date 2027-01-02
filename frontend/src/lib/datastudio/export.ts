// Exports: CSV that is safe to open in a spreadsheet, result tables as CSV, a data dictionary, and a reproducible Python script.

import type { AnalysisResult, ResultTable } from "./engine/common";
import type { Operation } from "./transform";
import { nRows, type Dataset, type Variable } from "./types";

/** The text in quotation marks when it holds a comma, a quotation mark or a line break, as CSV needs. */
export const csvQuote = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/**
 * One CSV field. Text that a spreadsheet would treat as a formula (starting with = + - @, tab or carriage return) is prefixed with an
 * apostrophe so it is shown as text and never executed (OWASP CSV injection guidance). Plain numbers are left alone.
 */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) s = `'${s}`;
  return csvQuote(s);
}

export function toCsv(header: string[], rows: unknown[][], cell: (v: unknown) => string = csvCell): string {
  return [header, ...rows].map((r) => r.map((v) => cell(v)).join(",")).join("\r\n") + "\r\n";
}

export function datasetToCsv(d: Dataset, useLabels = false): string {
  const n = nRows(d);
  const rows: unknown[][] = [];
  for (let i = 0; i < n; i++) rows.push(d.variables.map((v, j) => { const c = d.columns[j][i]; return useLabels && c !== null && v.valueLabels?.[String(c)] ? v.valueLabels[String(c)] : c; }));
  return toCsv(d.variables.map((v) => v.name), rows);
}

export function dictionaryRows(d: Dataset): { header: string[]; rows: unknown[][] } {
  return {
    header: ["Variable", "Label", "Type", "Measurement level", "Role", "Value labels", "Missing codes", "Valid min", "Valid max", "Formula", "Protocol link"],
    rows: d.variables.map((v) => [v.name, v.label ?? "", v.type, v.measure, v.role ?? "none",
      v.valueLabels ? Object.entries(v.valueLabels).map(([k, l]) => `${k}=${l}`).join("; ") : "", (v.missingCodes ?? []).join("; "),
      v.validMin ?? "", v.validMax ?? "", v.formula ?? "", v.protocolLink ?? ""]),
  };
}

export function tableToCsv(t: ResultTable): string { return toCsv(t.columns, t.rows); }

export function resultToCsv(r: AnalysisResult): string {
  return r.tables.map((t) => `${csvCell(t.title)}\r\n${tableToCsv(t)}${(t.notes ?? []).map((n) => `${csvCell(n)}\r\n`).join("")}`).join("\r\n");
}

// --- Reproducible Python ------------------------------------------------------------------------------------------------------------

const py = (s: string) => JSON.stringify(s);
const pyList = (a: string[]) => `[${a.map(py).join(", ")}]`;
/** A Python list of codes: numbers stay numbers, text stays text. */
const pyValues = (a: (string | number)[]) => `[${a.map((c) => (typeof c === "number" && Number.isFinite(c) ? String(c) : py(String(c)))).join(", ")}]`;

/** Python for the data-cleaning log, so the exact steps can be rerun outside ToProt. Steps without a direct equivalent are noted. */
function opsToPython(ops: Operation[]): string[] {
  const out: string[] = [];
  for (const o of ops) {
    switch (o.op) {
      case "rename": out.push(`df = df.rename(columns={${py(o.from)}: ${py(o.to)}})`); break;
      case "delete_columns": out.push(`df = df.drop(columns=${pyList(o.names)})`); break;
      case "drop_duplicates": out.push(`df = df.drop_duplicates(${o.by?.length ? `subset=${pyList(o.by)}` : ""}).reset_index(drop=True)`); break;
      case "drop_missing": out.push(`df = df.dropna(subset=${pyList(o.names)}, how=${py(o.how)}).reset_index(drop=True)`); break;
      case "impute": out.push(o.method === "constant" ? `df[${py(o.name)}] = df[${py(o.name)}].fillna(${JSON.stringify(o.value)})`
        : o.by ? `df[${py(o.name)}] = df[${py(o.name)}].fillna(df.groupby(${py(o.by)})[${py(o.name)}].transform(${o.method === "mode" ? "lambda s: s.mode().iloc[0] if not s.mode().empty else None" : JSON.stringify(o.method)}))`
        : `df[${py(o.name)}] = df[${py(o.name)}].fillna(df[${py(o.name)}].${o.method === "mode" ? "mode().iloc[0]" : `${o.method}()`})`); break;
      case "math": out.push(`df[${py(o.target)}] = ${{ ln: "np.log", log10: "np.log10", log2: "np.log2", log1p: "np.log1p", sqrt: "np.sqrt", square: "np.square", inverse: "1 / ", abs: "np.abs" }[o.fn]}(df[${py(o.name)}])`); break;
      case "standardize": out.push(o.method === "z" ? `df[${py(o.target)}] = (df[${py(o.name)}] - df[${py(o.name)}].mean()) / df[${py(o.name)}].std()` : o.method === "center" ? `df[${py(o.target)}] = df[${py(o.name)}] - df[${py(o.name)}].mean()` : `df[${py(o.target)}] = (df[${py(o.name)}] - df[${py(o.name)}].min()) / (df[${py(o.name)}].max() - df[${py(o.name)}].min())`); break;
      case "sort": out.push(`df = df.sort_values(${pyList(o.by.map((b) => b.name))}, ascending=[${o.by.map((b) => (b.desc ? "False" : "True")).join(", ")}], na_position="last").reset_index(drop=True)`); break;
      default: out.push(`# Step "${o.op}" was applied in ToProt Data Studio (${JSON.stringify(o).slice(0, 160)}). The version you export already contains its result.`);
    }
  }
  return out;
}

export function pythonScript(opts: { datasetName: string; versionNo: number; checksum: string; method: string; params: Record<string, unknown>; csvName: string; operations?: Operation[]; variables?: Variable[] }): string {
  const p = opts.params;
  const s = (k: string) => py(String(p[k]));
  const conf = Number(p.conf ?? 0.95);
  const L: string[] = [
    `# Reproducible analysis exported from ToProt Data Studio`,
    `# Dataset: ${opts.datasetName}, version ${opts.versionNo} (SHA-256 of canonical data: ${opts.checksum})`,
    `# Method: ${opts.method}. Parameters: ${JSON.stringify(p)}`,
    `# Requires: pandas, numpy, scipy, statsmodels. Results should match ToProt to within rounding.`,
    `import numpy as np`, `import pandas as pd`, `import scipy.stats as st`, `import statsmodels.api as sm`, `import statsmodels.formula.api as smf`, ``,
    `df = pd.read_csv(${py(opts.csvName)})  # the exported version of the dataset`,
  ];
  // Missing-value codes (such as 99 or "Not applicable") are stored as data in the CSV; ToProt treats them as missing, so must Python.
  const coded = (opts.variables ?? []).filter((v) => v.missingCodes?.length);
  if (coded.length) {
    L.push(`# Codes that mean "missing" in ToProt become NaN here too, so the counts and results match.`,
      `MISSING_CODES = {${coded.map((v) => `${py(v.name)}: ${pyValues(v.missingCodes!)}`).join(", ")}}`,
      `for col, codes in MISSING_CODES.items():`, `    if col not in df: continue`,
      `    df[col] = df[col].mask(df[col].isin(codes) | df[col].astype(str).isin([str(c) for c in codes]))`,
      `    try: df[col] = pd.to_numeric(df[col])`, `    except (ValueError, TypeError): pass  # a text column stays text`);
  }
  if (opts.operations?.length) L.push("", "# Cleaning steps already applied to this version, for the record:", ...opsToPython(opts.operations).map((l) => `# ${l}`));
  L.push("");
  const dropna = (cols: string[]) => `d = df[${pyList(cols)}].dropna()`;
  const Q = (n: string) => `Q(${py(n)})`;
  // A predictor with the reference category chosen for it. Numbers are compared as numbers, as pandas reads them.
  const refs = (p.references as Record<string, string> | undefined) ?? {};
  const T = (n: string) => (refs[n] === undefined ? Q(n) : `C(${Q(n)}, Treatment(reference=${opts.variables?.find((v) => v.name === n)?.type === "numeric" ? Number(refs[n]) : py(refs[n])}))`);
  switch (opts.method) {
    case "describe": L.push(`print(df[${pyList(p.variables as string[])}].describe())`, ...(p.by ? [`print(df.groupby(${s("by")})[${pyList(p.variables as string[])}].describe())`] : []), `print(df[${pyList(p.variables as string[])}].skew(), df[${pyList(p.variables as string[])}].kurt())`); break;
    case "frequencies": for (const v of p.variables as string[]) L.push(`print(df[${py(v)}].value_counts(dropna=False).sort_index())`); break;
    case "normality": L.push(`print(st.shapiro(df[${s("variable")}].dropna()))`); break;
    case "crosstab": L.push(dropna([String(p.row), String(p.col)]), `tab = pd.crosstab(d[${s("row")}], d[${s("col")}])`, `print(tab)`, `print(st.chi2_contingency(tab, correction=${p.yates ? "True" : "False"}))`, `if tab.shape == (2, 2): print(st.fisher_exact(tab))`); break;
    case "ttest_one": L.push(`print(st.ttest_1samp(df[${s("variable")}].dropna(), ${Number(p.mu)}))`); break;
    case "ttest_ind": L.push(dropna([String(p.outcome), String(p.group)]), `groups = sorted(d[${s("group")}].unique())`, `a = d.loc[d[${s("group")}].astype(str) == ${p.levelA !== undefined ? s("levelA") : "str(groups[0])"}, ${s("outcome")}]`, `b = d.loc[d[${s("group")}].astype(str) == ${p.levelB !== undefined ? s("levelB") : "str(groups[1])"}, ${s("outcome")}]`, `print("Welch:", st.ttest_ind(a, b, equal_var=False))`, `print("Student:", st.ttest_ind(a, b, equal_var=True))`, `print("Levene (median):", st.levene(a, b, center="median"))`); break;
    case "ttest_paired": L.push(dropna([String(p.a), String(p.b)]), `print(st.ttest_rel(d[${s("a")}], d[${s("b")}]))`); break;
    case "anova_oneway": L.push(dropna([String(p.outcome), String(p.group)]), `print(st.f_oneway(*[g[${s("outcome")}] for _, g in d.groupby(${s("group")})]))`, `from statsmodels.stats.oneway import anova_oneway`, `print(anova_oneway(d[${s("outcome")}], d[${s("group")}], use_var="unequal"))`, `from statsmodels.stats.multicomp import pairwise_tukeyhsd`, `print(pairwise_tukeyhsd(d[${s("outcome")}], d[${s("group")}].astype(str), alpha=${(1 - conf).toFixed(3)}))`); break;
    case "mannwhitney": L.push(dropna([String(p.outcome), String(p.group)]), `groups = sorted(d[${s("group")}].unique())`, `a = d.loc[d[${s("group")}].astype(str) == ${p.levelA !== undefined ? s("levelA") : "str(groups[0])"}, ${s("outcome")}]`, `b = d.loc[d[${s("group")}].astype(str) == ${p.levelB !== undefined ? s("levelB") : "str(groups[1])"}, ${s("outcome")}]`, `print(st.mannwhitneyu(a, b, alternative="two-sided"))`); break;
    case "wilcoxon": L.push(dropna([String(p.a), String(p.b)]), `print(st.wilcoxon(d[${s("a")}] - d[${s("b")}]))`); break;
    case "kruskal": L.push(dropna([String(p.outcome), String(p.group)]), `print(st.kruskal(*[g[${s("outcome")}] for _, g in d.groupby(${s("group")})]))`); break;
    case "friedman": L.push(dropna(p.variables as string[]), `print(st.friedmanchisquare(*[d[c] for c in ${pyList(p.variables as string[])}]))`); break;
    case "correlation": L.push(`print(df[${pyList(p.variables as string[])}].corr(method=${s("method")}))`); break;
    case "linear_regression": {
      const terms = [...(p.predictors as string[]).map(T), ...((p.polynomial as string[]) ?? []).map((v) => `I(${Q(v)}**2)`), ...((p.interactions as [string, string][]) ?? []).map(([a, b]) => `${T(a)}:${T(b)}`)];
      L.push(`# Text and nominal predictors: wrap them in C(...) to treat them as categorical, e.g. C(Q("group"), Treatment(reference="a")).`, `m = smf.ols(${py(`${Q(String(p.outcome))} ~ ${terms.join(" + ")}`)}, data=df).fit(${p.robust ? 'cov_type="HC3"' : ""})`, `print(m.summary())`); break;
    }
    case "logistic_regression": {
      const terms = [...(p.predictors as string[]).map(T), ...((p.interactions as [string, string][]) ?? []).map(([a, b]) => `${T(a)}:${T(b)}`)];
      L.push(`df["_event"] = (df[${s("outcome")}].astype(str) == ${p.event !== undefined ? s("event") : "None"}).astype(float).where(df[${s("outcome")}].notna())`, `m = smf.logit(${py(`_event ~ ${terms.join(" + ")}`)}, data=df).fit()`, `print(m.summary())`, `print(np.exp(m.params), np.exp(m.conf_int(alpha=${(1 - conf).toFixed(3)})))`); break;
    }
    case "associated_factors": {
      const factors = p.factors as string[], adj = (p.adjusted as string[]) ?? [], forced = (p.asCategorical as string[]) ?? [];
      const category = (n: string) => { const v = opts.variables?.find((x) => x.name === n); return forced.includes(n) || refs[n] !== undefined || (v ? v.type !== "numeric" || v.measure !== "scale" : false); };
      const yes = p.event !== undefined ? s("event") : `str(sorted(df[${s("outcome")}].dropna().unique())[-1])`;
      L.push(`df["_event"] = (df[${s("outcome")}].astype(str).str.replace(r"\\.0$", "", regex=True) == ${yes}).astype(float).where(df[${s("outcome")}].notna())`,
        `factors, adjusted = ${pyList(factors)}, ${pyList(adj)}`, `categories = set(${pyList(factors.filter(category))}) | {f for f in factors if df[f].nunique() == 2 or df[f].dtype == object}`,
        `references = {${factors.filter((n) => refs[n] !== undefined).map((n) => `${py(n)}: ${opts.variables?.find((v) => v.name === n)?.type === "numeric" ? Number(refs[n]) : py(refs[n])}`).join(", ")}}`,
        `term = lambda f: f'C(Q("{f}"), Treatment(reference={references.get(f, sorted(df[f].dropna().unique())[0])!r}))' if f in categories else f'Q("{f}")'`,
        ...(p.rows === "same" ? [`df = df.dropna(subset=["_event"] + ${adj.length ? "adjusted" : "factors"})  # the same people for crude and adjusted`] : []),
        `def odds(m): return pd.concat([np.exp(m.params), np.exp(m.conf_int(alpha=${(1 - conf).toFixed(3)})), m.pvalues], axis=1).iloc[1:].set_axis(["OR", "lower", "upper", "p"], axis=1).to_string()`,
        `for f in factors:  # each factor on its own`, `    d = df[["_event", f]].dropna()`,
        `    if f in categories:`, `        tab = pd.crosstab(d[f], d["_event"]); chi2, pv, dof, expected = st.chi2_contingency(tab, correction=False)`, `        print(tab, "chi-square", chi2, "df", dof, "p", pv)`,
        `        if (expected < 5).mean() > 0.2 or (expected < 1).any(): print("Small expected counts: ToProt reports Fisher's exact test", st.fisher_exact(tab) if tab.shape == (2, 2) else "(in R: fisher.test)")`,
        `    try: print(odds(smf.logit("_event ~ " + term(f), data=d).fit(disp=0)))`, `    except Exception as e: print(f, "not estimable:", e)`,
        ...(adj.length ? [`# All chosen factors together. ToProt first leaves out people in a category where everyone, or no one, has the outcome.`, `d = df[["_event"] + adjusted].dropna()`, `m = smf.logit("_event ~ " + " + ".join(term(f) for f in adjusted), data=d).fit(disp=0)`, `print(m.nobs, odds(m))`] : []));
      break;
    }
    case "prevalence_ratios": case "factors_continuous": case "hazard_ratios": {
      const factors = p.factors as string[], adj = (p.adjusted as string[]) ?? [], forced = (p.asCategorical as string[]) ?? [], m = opts.method;
      const category = (n: string) => { const v = opts.variables?.find((x) => x.name === n); return forced.includes(n) || refs[n] !== undefined || (v ? v.type !== "numeric" || v.measure !== "scale" : false); };
      const yes = p.event !== undefined ? s("event") : `str(sorted(df[${s("outcome")}].dropna().unique())[-1])`;
      const y = m === "factors_continuous" ? [String(p.outcome)] : m === "hazard_ratios" ? ["_event", String(p.time)] : ["_event"];
      L.push(...(m === "factors_continuous" ? [] : [`df["_event"] = (df[${s("outcome")}].astype(str).str.replace(r"\\.0$", "", regex=True) == ${yes}).astype(float).where(df[${s("outcome")}].notna())`]),
        `factors, adjusted, outcome = ${pyList(factors)}, ${pyList(adj)}, ${pyList(y)}`, `categories = set(${pyList(factors.filter(category))}) | {f for f in factors if df[f].nunique() == 2 or df[f].dtype == object}`,
        `references = {${factors.filter((n) => refs[n] !== undefined).map((n) => `${py(n)}: ${opts.variables?.find((v) => v.name === n)?.type === "numeric" ? Number(refs[n]) : py(refs[n])}`).join(", ")}}`,
        `term = lambda f: f'C(Q("{f}"), Treatment(reference={references.get(f, sorted(df[f].dropna().unique())[0])!r}))' if f in categories else f'Q("{f}")'`,
        ...(p.rows === "same" ? [`df = df.dropna(subset=outcome + ${adj.length ? "adjusted" : "factors"})  # the same people for crude and adjusted`] : []),
        ...(m === "prevalence_ratios" ? [`fit = lambda rhs, d: smf.glm("_event ~ " + rhs, data=d, family=sm.families.Poisson()).fit(cov_type="HC0")  # robust (sandwich) errors, as ToProt`,
          `show = lambda r: pd.concat([np.exp(r.params), np.exp(r.conf_int(alpha=${(1 - conf).toFixed(3)})), r.pvalues], axis=1).iloc[1:].set_axis(["PR", "lower", "upper", "p"], axis=1).to_string()`]
          : m === "factors_continuous" ? [`fit = lambda rhs, d: smf.ols(${py(`Q("${String(p.outcome)}") ~ `)} + rhs, data=d).fit()`,
          `show = lambda r: pd.concat([r.params, r.conf_int(alpha=${(1 - conf).toFixed(3)}), r.pvalues], axis=1).iloc[1:].set_axis(["difference", "lower", "upper", "p"], axis=1).to_string()`]
          : [`from statsmodels.duration.hazard_regression import PHReg`, `fit = lambda rhs, d: PHReg.from_formula(${py(`Q("${String(p.time)}") ~ `)} + rhs, data=d, status=d["_event"], ties="breslow").fit()`,
          `show = lambda r: pd.DataFrame(np.column_stack([np.exp(r.params), np.exp(r.conf_int(alpha=${(1 - conf).toFixed(3)})), r.pvalues]), index=r.model.exog_names, columns=["HR", "lower", "upper", "p"]).to_string()`]),
        ...(m === "factors_continuous" ? [`drop_empty = lambda d, fs: d`] : [`def drop_empty(d, fs):  # as ToProt: leave out a category where no one has the outcome, until none is left`,
          `    while True:`, `        bad = [(f, g) for f in fs if f in categories for g, n in d.groupby(f)["_event"].sum().items() if n == 0]`,
          `        if not bad: return d`, `        for f, g in bad: d = d[d[f] != g]`]),
        `for f in factors:  # each factor on its own`, `    d = drop_empty(df[outcome + [f]].dropna(), [f])`, `    try: print(f, show(fit(term(f), d)))`, `    except Exception as e: print(f, "not estimable:", e)`,
        ...(adj.length ? [`d = drop_empty(df[outcome + adjusted].dropna(), adjusted)`, `r = fit(" + ".join(term(f) for f in adjusted), d)`, `print("adjusted", len(d), show(r))`] : []));
      break;
    }
    case "diagnostic_compare": {
      const tests = p.tests as string[], pos = (p.positives as Record<string, string>) ?? {};
      L.push(`from statsmodels.stats.proportion import proportion_confint`, `from sklearn.metrics import roc_auc_score  # pip install scikit-learn`,
        `ref = df[${s("reference")}].astype(str) == ${p.diseased !== undefined ? s("diseased") : "None"}`, `POSITIVE = {${Object.entries(pos).map(([k, v]) => `${py(k)}: ${py(v)}`).join(", ")}}  # other yes/no tests count "Yes"`,
        ...(p.rows === "same" ? [`df = df.dropna(subset=${pyList([String(p.reference), ...tests])})`, `ref = ref.loc[df.index]`] : []),
        `w = lambda x, n: (x / n, *proportion_confint(x, n, alpha=${(1 - conf).toFixed(3)}, method="wilson"))`,
        `for t in ${pyList(tests)}:`, `    d = df[[t]].join(ref.rename("_ref")).dropna()`,
        `    if pd.api.types.is_numeric_dtype(d[t]) and d[t].nunique() > 2: print(t, "AUC", roc_auc_score(d["_ref"], d[t])); continue`,
        `    plus = d[t].astype(str) == POSITIVE.get(t, "Yes"); dis = d["_ref"]`,
        `    tp, fp, fn, tn = (plus & dis).sum(), (plus & ~dis).sum(), (~plus & dis).sum(), (~plus & ~dis).sum()`,
        `    print(t, "sensitivity", w(tp, tp + fn), "specificity", w(tn, tn + fp), "PPV", w(tp, tp + fp), "NPV", w(tn, tn + fn), "accuracy", w(tp + tn, len(d)), "AUC", roc_auc_score(dis, plus))`);
      break;
    }
    case "findings_table": {
      const counted = (p.counted as Record<string, string>) ?? {};
      L.push(`YES = {"yes", "y", "true", "present", "positive", "pos", "1", "1.0"}  # answers counted; others are in COUNTED`, `UNKNOWN = {"unknown", "not known", "don't know", "not examined", "not done", "not assessed", "not tested", "not recorded", "not applicable", "na", "n/a", "unsure", "not sure", "refused", "missing"}  # left out of n`, `COUNTED = ${`{${Object.entries(counted).map(([k, v]) => `${py(k)}: ${py(v)}`).join(", ")}}`}`,
        ...(opts.variables?.some((v) => (p.variables as string[]).includes(v.name) && v.valueLabels) ? [`LABELS = {${opts.variables.filter((v) => (p.variables as string[]).includes(v.name) && v.valueLabels).map((v) => `${py(v.name)}: {${Object.entries(v.valueLabels!).map(([k, l]) => `${py(k)}: ${py(l)}`).join(", ")}}`).join(", ")}}`] : [`LABELS = {}`]),
        `def read(v, x):  # True, False, or left out`, `    k = x.dropna().astype(str).str.replace(r"\\.0$", "", regex=True)`, `    if v in COUNTED: return k == COUNTED[v]`, `    k = k.map(lambda c: LABELS.get(v, {}).get(c, c)).str.strip().str.lower(); return k[~k.isin(UNKNOWN)].isin(YES)`,
        `for name, g in [("All", df)]${p.by ? ` + [(str(k), g) for k, g in df.groupby(${s("by")})]` : ""}:`, `    for v in ${pyList(p.variables as string[])}:`, `        x = read(v, g[v]); n = int(x.sum())`, `        print(name, v, len(x), n, round(100 * n / len(x), 1) if len(x) else None)`);
      break;
    }
    case "gee": {
      const fam = String(p.family ?? "binomial"), rhs = ((p.predictors as string[]) ?? []).map(T).join(" + ") || "1";
      if (fam === "binomial") L.push(`df["_event"] = (df[${s("outcome")}].astype(str) == ${p.event !== undefined ? s("event") : "None"}).astype(float).where(df[${s("outcome")}].notna())`);
      const lhs = fam === "binomial" ? "_event" : Q(String(p.outcome));
      L.push(dropna([fam === "binomial" ? "_event" : String(p.outcome), ...((p.predictors as string[]) ?? []), String(p.cluster)]),
        `m = smf.gee(${py(`${lhs} ~ ${rhs}`)}, groups=${s("cluster")}, data=d, family=sm.families.${fam === "binomial" ? "Binomial" : fam === "poisson" ? "Poisson" : "Gaussian"}(), cov_struct=sm.cov_struct.${p.corstr === "independence" ? "Independence" : "Exchangeable"}()).fit()`,
        `print(m.summary())  # robust (sandwich) standard errors, as ToProt`, ...(fam !== "gaussian" ? [`print(np.exp(m.params), np.exp(m.conf_int(alpha=${(1 - conf).toFixed(3)})))`] : []), `print("within-cluster correlation", m.model.cov_struct.dep_params)`);
      break;
    }
    case "mixed_linear": {
      const rhs = ((p.predictors as string[]) ?? []).map(T).join(" + ") || "1";
      L.push(dropna([String(p.outcome), ...((p.predictors as string[]) ?? []), String(p.cluster)]), `m = smf.mixedlm(${py(`${Q(String(p.outcome))} ~ ${rhs}`)}, d, groups=d[${s("cluster")}]).fit(reml=True)`, `print(m.summary())`,
        `tau2 = float(m.cov_re.iloc[0, 0]); print("between-cluster variance", tau2, "residual variance", m.scale, "ICC", tau2 / (tau2 + m.scale))`,
        `# ToProt's standard errors are lme4's (sigma² (X'V⁻¹X)⁻¹); statsmodels' differ slightly. In R: lme4::lmer(y ~ x + (1 | cluster), REML = TRUE).`);
      break;
    }
    case "multiple_imputation": {
      const preds = (p.predictors as string[]) ?? [], aux = (p.auxiliary as string[]) ?? [];
      const cols = [String(p.outcome), ...(p.time ? [String(p.time)] : []), ...preds, ...aux].filter((v, i, a) => a.indexOf(v) === i);
      const M = Number(p.m ?? 20), IT = Number(p.iterations ?? 10), SEED = Number(p.seed ?? 1);
      const rhs = preds.length ? preds.map(Q).join(" + ") : "1";
      L.push(`# ToProt imputed by chained equations (predictive mean matching for numbers, logistic or multinomial models for categories), m = ${M}, ${IT} iterations, seed ${SEED}, and pooled with Rubin's rules.`,
        `# Imputed values are random draws, so another program gives close but not identical figures.`,
        `# In R: imp <- mice::mice(df[, c(${cols.map((c) => JSON.stringify(c)).join(", ")})], m = ${M}, maxit = ${IT}, seed = ${SEED}); summary(mice::pool(with(imp, ...)))`);
      if (p.analysis === "linear_regression" || p.analysis === "logistic_regression") {
        const outcome = p.analysis === "logistic_regression" ? "_event" : Q(String(p.outcome));
        if (p.analysis === "logistic_regression") L.push(`df["_event"] = (df[${s("outcome")}].astype(str) == ${p.event !== undefined ? s("event") : "None"}).astype(float).where(df[${s("outcome")}].notna())`);
        L.push(`from statsmodels.imputation.mice import MICEData, MICE`, `# statsmodels imputes numeric columns only: code categories as numbers first.`,
          `imp = MICEData(df[${pyList(cols.map((c) => (c === String(p.outcome) && p.analysis === "logistic_regression" ? "_event" : c)))}].apply(pd.to_numeric, errors="coerce"))`,
          `res = MICE(${py(`${outcome} ~ ${rhs}`)}, ${p.analysis === "logistic_regression" ? "sm.GLM, imp, init_kwds={\"family\": sm.families.Binomial()}" : "sm.OLS, imp"}).fit(n_burnin=${IT}, n_imputations=${M})`, `print(res.summary())`);
      }
      break;
    }
    case "kaplan_meier": L.push(`from statsmodels.duration.survfunc import SurvfuncRight, survdiff`, dropna([String(p.time), String(p.event), ...(p.group ? [String(p.group)] : [])]), `print(SurvfuncRight(d[${s("time")}], d[${s("event")}]).summary())`, ...(p.group ? [`print(survdiff(d[${s("time")}], d[${s("event")}], d[${s("group")}]))`] : [])); break;
    case "cox": L.push(`from statsmodels.duration.hazard_regression import PHReg`, `m = PHReg.from_formula(${py(`${Q(String(p.time))} ~ ${(p.predictors as string[]).map(T).join(" + ")}`)}, data=df.dropna(), status=df.dropna()[${s("event")}], ties="breslow").fit()`, `print(m.summary())`, `# Proportional-hazards test: in R, survival::cox.zph(coxph(..., ties = "breslow")) with the default Kaplan-Meier transform.`); break;
    case "kappa": L.push(`from statsmodels.stats.inter_rater import cohens_kappa`, dropna([String(p.a), String(p.b)]), `print(cohens_kappa(pd.crosstab(d[${s("a")}], d[${s("b")}])${p.weights && p.weights !== "none" ? `, wt=${s("weights")}` : ""}))`); break;
    case "table1": {
      const vars = p.variables as string[], med = (p.medianVars as string[]) ?? [], dp = Number(p.decimals ?? 1);
      L.push(`d = df${p.by ? `.dropna(subset=[${s("by")}])` : ""}`, `groups = [("Overall", d)]${p.by ? ` + [(str(k), g) for k, g in d.groupby(${s("by")})]` : ""}`, `rows = []`,
        `for v in ${pyList(vars)}:`,
        `    for name, g in groups:`,
        `        x = g[v]`,
        `        if v in ${pyList(med)}: cell = f"{x.median():.${dp}f} [{x.quantile(0.25):.${dp}f}, {x.quantile(0.75):.${dp}f}]"`,
        `        elif pd.api.types.is_numeric_dtype(x) and x.nunique() > 2: cell = f"{x.mean():.${dp}f} ({x.std():.${dp}f})"`,
        `        else: cell = "; ".join(f"{k}: {n} ({100 * n / x.notna().sum():.${dp}f}%)" for k, n in x.value_counts().sort_index().items())`,
        `        rows.append((v, name, cell, int(x.isna().sum())))`,
        `print(pd.DataFrame(rows, columns=["variable", "group", "summary", "missing"]).pivot(index="variable", columns="group"))`);
      if (p.pvalues && p.by) L.push(`# p-values: Welch t-test or Welch ANOVA (mean rows), Mann-Whitney or Kruskal-Wallis (median rows), chi-square or Fisher's exact (categorical rows).`);
      break;
    }
    case "anova_factorial": {
      const fac = (p.factors as string[]).map((f) => `C(${Q(f)}, Sum)`), covs = ((p.covariates as string[]) ?? []).map(Q);
      L.push(`from statsmodels.stats.anova import anova_lm`, `m = smf.ols(${py(`${Q(String(p.outcome))} ~ ${fac.join(p.interactions === false ? " + " : " * ")}${covs.length ? ` + ${covs.join(" + ")}` : ""}`)}, data=df).fit()`, `print(anova_lm(m, typ=${p.ssType === "2" ? 2 : 3}))`);
      if (p.posthoc !== "none") L.push(`# Estimated marginal means and ${p.posthoc === "bonferroni" ? "Bonferroni" : "Tukey"}-adjusted pairwise comparisons: in R, emmeans::emmeans(model, "factor") then pairs(..., adjust = "${p.posthoc === "bonferroni" ? "bonferroni" : "tukey"}").`);
      if (covs.length) L.push(`# Homogeneity of slopes: add factor x covariate terms and test them`, `ms = smf.ols(${py(`${Q(String(p.outcome))} ~ ${fac.join(p.interactions === false ? " + " : " * ")} + ${covs.join(" + ")} + ${fac.flatMap((f) => covs.map((c) => `${f}:${c}`)).join(" + ")}`)}, data=df).fit()`, `print(anova_lm(ms, typ=3))`);
      break;
    }
    case "glm": {
      const terms = [...(p.predictors as string[]).map(T), ...((p.interactions as [string, string][]) ?? []).map(([a, b]) => `${T(a)}:${T(b)}`)];
      const f = py(`${Q(String(p.outcome))} ~ ${terms.join(" + ")}`);
      const cols = [String(p.outcome), ...(p.predictors as string[]), ...(p.exposure ? [String(p.exposure)] : [])];
      L.push(dropna(cols), ...(p.exposure ? [`off = np.log(d[${s("exposure")}])`] : []));
      const fitArgs = p.robust ? `cov_type="HC0"` : "";
      if (p.family === "negbin") L.push(`m = smf.negativebinomial(${f}, data=d${p.exposure ? ", offset=off" : ""}, loglike_method="nb2").fit(method="newton", maxiter=200${fitArgs ? `, ${fitArgs}` : ""})`);
      else L.push(`m = smf.glm(${f}, data=d, family=sm.families.${p.family === "gamma" ? "Gamma(link=sm.families.links.Log())" : "Poisson()"}${p.exposure ? ", offset=off" : ""}).fit(${fitArgs})`);
      L.push(`print(m.summary())`, `print(np.exp(m.params), np.exp(m.conf_int(alpha=${(1 - conf).toFixed(3)})))`);
      break;
    }
    case "multinomial_logistic": {
      L.push(dropna([String(p.outcome), ...(p.predictors as string[])]), `# The reference category is the first in sorted order${p.reference !== undefined ? `; reorder so ${s("reference")} comes first` : ""}.`,
        `cats = sorted(d[${s("outcome")}].astype(str).unique())${p.reference !== undefined ? `\ncats.remove(${s("reference")}); cats.insert(0, ${s("reference")})` : ""}`,
        `d["_y"] = d[${s("outcome")}].astype(str).map({c: i for i, c in enumerate(cats)})`,
        `m = smf.mnlogit(${py(`_y ~ ${(p.predictors as string[]).map(T).join(" + ")}`)}, data=d).fit(method="newton")`, `print(m.summary())`, `print(np.exp(m.params))`);
      break;
    }
    case "ordinal_logistic": {
      L.push(`from statsmodels.miscmodels.ordinal_model import OrderedModel`, dropna([String(p.outcome), ...(p.predictors as string[])]),
        `y = pd.Categorical(d[${s("outcome")}], ordered=True)  # categories in sorted order`,
        `X = pd.get_dummies(d[${pyList(p.predictors as string[])}], drop_first=True, dtype=float)`,
        `m = OrderedModel(y, X, distr="logit").fit(method="bfgs", maxiter=1000)`, `print(m.summary())`, `print(np.exp(m.params[:X.shape[1]]))`);
      break;
    }
    case "pca": L.push(dropna(p.variables as string[]), `R = np.corrcoef(d.values, rowvar=False)`, `ev, vec = np.linalg.eigh(R)`, `order = np.argsort(ev)[::-1]; ev, vec = ev[order], vec[:, order]`, `print("eigenvalues", ev, "explained", ev / ev.sum())`, `print(pd.DataFrame(vec * np.sqrt(ev), index=d.columns))  # loadings (signs may differ)`); break;
    case "bootstrap_ci": L.push(`x = df[${s("variable")}].dropna().to_numpy()`, `# ToProt draws resamples with the mulberry32 generator (seed ${Number(p.seed ?? 20261124)}); NumPy's generator differs, so intervals agree within Monte Carlo error.`, ...(["mean", "median"].filter((st) => p.statistic === st || !p.statistic || p.statistic === "both").map((st) => `print(${py(st)}, st.bootstrap((x,), np.${st}, n_resamples=${Number(p.replicates ?? 2000)}, confidence_level=${conf}, method="BCa", random_state=${Number(p.seed ?? 20261124)}).confidence_interval)`))); break;
    case "permutation_test": L.push(dropna([String(p.outcome), String(p.group)]), `groups = sorted(d[${s("group")}].unique())`, `a = d.loc[d[${s("group")}].astype(str) == ${p.levelA !== undefined ? s("levelA") : "str(groups[0])"}, ${s("outcome")}]`, `b = d.loc[d[${s("group")}].astype(str) == ${p.levelB !== undefined ? s("levelB") : "str(groups[1])"}, ${s("outcome")}]`, `res = st.permutation_test((a, b), lambda u, v, axis=-1: np.abs(np.mean(u, axis=axis) - np.mean(v, axis=axis)), permutation_type="independent", alternative="greater", n_resamples=${Number(p.permutations ?? 10000)}, vectorized=True, random_state=${Number(p.seed ?? 20261124)})`, `print(res.statistic, res.pvalue)  # exact when n_resamples covers every relabelling`); break;
    case "mcnemar": L.push(`from statsmodels.stats.contingency_tables import mcnemar`, dropna([String(p.a), String(p.b)]), `tab = pd.crosstab(d[${s("a")}], d[${s("b")}])`, `print(tab)`, `discordant = tab.values[0, 1] + tab.values[1, 0]`, `print(mcnemar(tab.values, exact=bool(discordant < 25), correction=True))  # ToProt: exact binomial below 25 discordant pairs`); break;
    case "cochran_q": L.push(`from statsmodels.stats.contingency_tables import cochrans_q`, dropna(p.variables as string[]), `# Each column must be coded 0/1 (or two values; the higher one counts as 1).`, `X = d.apply(lambda c: (c == sorted(c.unique())[-1]).astype(int))`, `print(X.mean())`, `print(cochrans_q(X.values))`); break;
    case "partial_correlation": {
      const ctrl = p.controls as string[];
      L.push(dropna([String(p.x), String(p.y), ...ctrl]), `Z = sm.add_constant(d[${pyList(ctrl)}])`, `rx = sm.OLS(d[${s("x")}], Z).fit().resid`, `ry = sm.OLS(d[${s("y")}], Z).fit().resid`,
        `r = np.corrcoef(rx, ry)[0, 1]; df_ = len(d) - 2 - ${ctrl.length}`, `t = r * np.sqrt(df_ / (1 - r ** 2))`, `print("partial r", r, "df", df_, "p", 2 * st.t.sf(abs(t), df_))`,
        `z = np.arctanh(r); h = st.norm.ppf(${(1 + conf) / 2}) / np.sqrt(len(d) - 3 - ${ctrl.length})`, `print("CI", np.tanh(z - h), np.tanh(z + h))`);
      break;
    }
    case "risk_2x2": L.push(dropna([String(p.exposure), String(p.outcome)]), `exp_ = d[${s("exposure")}].astype(str) == ${s("exposed")}`, `ev = d[${s("outcome")}].astype(str) == ${s("event")}`,
      `a, b, c, e = (exp_ & ev).sum(), (exp_ & ~ev).sum(), (~exp_ & ev).sum(), (~exp_ & ~ev).sum()`, `t = sm.stats.Table2x2(np.array([[a, b], [c, e]]))`, `print(t.summary(alpha=${(1 - conf).toFixed(3)}))`,
      `r1, r0 = a / (a + b), c / (c + e); rd = r1 - r0; se = np.sqrt(r1 * (1 - r1) / (a + b) + r0 * (1 - r0) / (c + e))`, `print("risk difference", rd, rd - st.norm.ppf(${(1 + conf) / 2}) * se, rd + st.norm.ppf(${(1 + conf) / 2}) * se)`); break;
    case "diagnostic": L.push(`from statsmodels.stats.proportion import proportion_confint`, dropna([String(p.test), String(p.reference)]), `pos = d[${s("test")}].astype(str) == ${s("testPositive")}`, `dis = d[${s("reference")}].astype(str) == ${s("diseased")}`,
      `tp, fp, fn, tn = (pos & dis).sum(), (pos & ~dis).sum(), (~pos & dis).sum(), (~pos & ~dis).sum()`,
      `for name, k, n in [("sensitivity", tp, tp + fn), ("specificity", tn, tn + fp), ("PPV", tp, tp + fp), ("NPV", tn, tn + fn)]:`, `    print(name, k / n, proportion_confint(k, n, alpha=${(1 - conf).toFixed(3)}, method="wilson"))`,
      `sens, spec = tp / (tp + fn), tn / (tn + fp); z = st.norm.ppf(${(1 + conf) / 2})`,
      `lr_pos = sens / (1 - spec); se = np.sqrt(1 / tp - 1 / (tp + fn) + 1 / fp - 1 / (fp + tn)); print("LR+", lr_pos, np.exp(np.log(lr_pos) - z * se), np.exp(np.log(lr_pos) + z * se))`,
      `lr_neg = (1 - sens) / spec; se = np.sqrt(1 / fn - 1 / (tp + fn) + 1 / tn - 1 / (fp + tn)); print("LR-", lr_neg, np.exp(np.log(lr_neg) - z * se), np.exp(np.log(lr_neg) + z * se))`); break;
    case "roc": L.push(dropna([String(p.score), String(p.reference)]), `y = (d[${s("reference")}].astype(str) == ${s("diseased")}).to_numpy()`, `x = ${p.lowerIsPositive ? "-" : ""}d[${s("score")}].to_numpy(dtype=float)  # higher = more likely diseased`,
      `pos, neg = x[y], x[~y]`, `psi = lambda u, v: (u > v) + 0.5 * (u == v)`, `V10 = np.array([psi(v, neg).mean() for v in pos]); V01 = np.array([psi(pos, v).mean() for v in neg])`,
      `auc = V10.mean(); se = np.sqrt(V10.var(ddof=1) / len(pos) + V01.var(ddof=1) / len(neg))  # DeLong`, `z = st.norm.ppf(${(1 + conf) / 2}); print("AUC", auc, "CI", max(0, auc - z * se), min(1, auc + z * se))`,
      `cuts = np.unique(x); youden = [((pos >= c).mean() + (neg < c).mean() - 1, c) for c in cuts]; j, cut = max(youden)`, `print("Youden cutoff", ${p.lowerIsPositive ? "-cut" : "cut"}, "J", j)`); break;
    case "mantel_haenszel": L.push(dropna([String(p.exposure), String(p.outcome), String(p.stratum)]), `tables = []`, `for _, g in d.groupby(${s("stratum")}):`,
      `    e = g[${s("exposure")}].astype(str) == ${s("exposed")}; o = g[${s("outcome")}].astype(str) == ${s("event")}`, `    tables.append(np.array([[(e & o).sum(), (e & ~o).sum()], [(~e & o).sum(), (~e & ~o).sum()]]))`,
      `mh = sm.stats.StratifiedTable(tables)`, `print(mh.summary(alpha=${(1 - conf).toFixed(3)}))  # pooled OR (Robins-Breslow-Greenland CI), test of OR = 1, Breslow-Day test of homogeneity`); break;
    case "reliability": L.push(dropna(p.variables as string[]), `X = d.to_numpy(dtype=float); n, k = X.shape`,
      `alpha = k / (k - 1) * (1 - X.var(axis=0, ddof=1).sum() / X.sum(axis=1).var(ddof=1)); print("Cronbach's alpha", alpha)`,
      `g = X.mean(); msr = k * ((X.mean(1) - g) ** 2).sum() / (n - 1); msc = n * ((X.mean(0) - g) ** 2).sum() / (k - 1)`,
      `mse = ((X - X.mean(1, keepdims=True) - X.mean(0, keepdims=True) + g) ** 2).sum() / ((n - 1) * (k - 1)); msw = ((X - X.mean(1, keepdims=True)) ** 2).sum() / (n * (k - 1))`,
      `print("ICC1", (msr - msw) / (msr + (k - 1) * msw)); print("ICC2", (msr - mse) / (msr + (k - 1) * mse + k * (msc - mse) / n)); print("ICC3", (msr - mse) / (msr + (k - 1) * mse))`); break;
    case "bland_altman": L.push(dropna([String(p.a), String(p.b)]), `diff = d[${s("a")}] - d[${s("b")}]; avg = (d[${s("a")}] + d[${s("b")}]) / 2; n = len(diff)`,
      `bias, sd = diff.mean(), diff.std(ddof=1); lo, hi = bias - 1.96 * sd, bias + 1.96 * sd; tq = st.t.ppf(${(1 + conf) / 2}, n - 1)`,
      `print("bias", bias, (bias - tq * sd / np.sqrt(n), bias + tq * sd / np.sqrt(n)))`, `se_loa = sd * np.sqrt(3 / n)  # Bland and Altman (1986)`,
      `print("limits of agreement", lo, (lo - tq * se_loa, lo + tq * se_loa), hi, (hi - tq * se_loa, hi + tq * se_loa))`, `print(sm.OLS(diff, sm.add_constant(avg)).fit().summary().tables[1])  # proportional bias: slope of difference on mean`); break;
    case "meta_analysis": {
      const input = String(p.input ?? "binary"), measure = String(p.measure ?? "OR"), model = String(p.model ?? "REML");
      const cols = (input === "proportion" ? ["cases", "total"] : ["e1", "n1", "e2", "n2", "m1", "sd1", "m2", "sd2", "yi", "se"]).filter((k) => p[k]);
      const pm = measure === "PFT" ? "PFT" : "PLO";
      L.push(`d = df.dropna(subset=${pyList(cols.map((k) => String(p[k])))})`, `col = lambda k: d[k].to_numpy(dtype=float)`);
      if (input === "binary") {
        L.push(`e1, n1, e2, n2 = col(${s("e1")}), col(${s("n1")}), col(${s("e2")}), col(${s("n2")})`);
        if (measure === "RD") L.push(`p1, p2 = e1 / n1, e2 / n2; eff = p1 - p2; var = p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2`);
        else L.push(`z = 0.5 * ((e1 == 0) | (e2 == 0) | (e1 == n1) | (e2 == n2))  # 0.5 added only to studies with a zero cell`, `a, b, c, e = e1 + z, n1 - e1 + z, e2 + z, n2 - e2 + z`,
          measure === "OR" ? `eff = np.log(a * e / (b * c)); var = 1 / a + 1 / b + 1 / c + 1 / e  # log odds ratio` : `eff = np.log((a / (a + b)) / (c / (c + e))); var = 1 / a - 1 / (a + b) + 1 / c - 1 / (c + e)  # log risk ratio`);
      } else if (input === "continuous") {
        L.push(`m1, s1, n1, m2, s2, n2 = col(${s("m1")}), col(${s("sd1")}), col(${s("n1")}), col(${s("m2")}), col(${s("sd2")}), col(${s("n2")})`);
        if (measure === "SMD") L.push(`sp = np.sqrt(((n1 - 1) * s1 ** 2 + (n2 - 1) * s2 ** 2) / (n1 + n2 - 2)); J = 1 - 3 / (4 * (n1 + n2) - 9)`, `eff = J * (m1 - m2) / sp; var = (n1 + n2) / (n1 * n2) + eff ** 2 / (2 * (n1 + n2))  # Hedges' g`);
        else L.push(`eff = m1 - m2; var = s1 ** 2 / n1 + s2 ** 2 / n2`);
      } else if (input === "proportion") {
        L.push(`x, n = col(${s("cases")}), col(${s("total")})`);
        if (pm === "PFT") L.push(`eff = 0.5 * (np.arcsin(np.sqrt(x / (n + 1))) + np.arcsin(np.sqrt((x + 1) / (n + 1)))); var = 1 / (4 * n + 2)  # Freeman-Tukey double arcsine`);
        else L.push(`z = 0.5 * ((x == 0) | (x == n))  # 0.5 added only to studies with 0 or n cases`, `eff = np.log((x + z) / (n - x + z)); var = 1 / (x + z) + 1 / (n - x + z)  # logit`);
      } else L.push(`eff, var = col(${s("yi")}), col(${s("se")}) ** 2`);
      L.push(`w = 1 / var; k = len(eff); fe = (w * eff).sum() / w.sum(); Q = (w * (eff - fe) ** 2).sum()`,
        `tau2 = ${model === "EE" ? "0.0  # common-effect model" : "max(0.0, (Q - (k - 1)) / (w.sum() - (w ** 2).sum() / w.sum()))  # DerSimonian-Laird"}`,
        `wr = 1 / (var + tau2); est = (wr * eff).sum() / wr.sum(); se = np.sqrt(1 / wr.sum()); zq = st.norm.ppf(${(1 + conf) / 2})`,
        `print("pooled", est, "CI", est - zq * se, est + zq * se, "p", 2 * st.norm.sf(abs(est / se)))`,
        `print("Q", Q, "df", k - 1, "p", st.chi2.sf(Q, k - 1), "I2", max(0.0, (Q - (k - 1)) / Q) if Q > 0 else 0.0, "tau2", tau2)`);
      if (model === "REML") L.push(`# ToProt estimated tau² by REML; the DerSimonian-Laird value above is close but not identical. In R: metafor::rma(yi = eff, vi = var, method = "REML") matches ToProt.`);
      if ((input === "binary" && measure !== "RD") || (input === "generic" && p.logScale)) L.push(`print("as a ratio", np.exp(est), np.exp(est - zq * se), np.exp(est + zq * se))`);
      if (input === "proportion" && pm === "PLO") L.push(`inv = lambda t: 1 / (1 + np.exp(-t)); print("as a proportion", inv(est), inv(est - zq * se), inv(est + zq * se))`);
      if (input === "proportion" && pm === "PFT") L.push(`nh = len(n) / (1 / n).sum()  # harmonic mean of the study sizes`,
        `def inv(t):  # Miller's inversion, as metafor's transf.ipft.hm`,
        `    if t <= 0.5 * np.arcsin(np.sqrt(1 / (nh + 1))): return 0.0`,
        `    if t >= 0.5 * (np.arcsin(np.sqrt(nh / (nh + 1))) + np.pi / 2): return 1.0`,
        `    s = np.sin(2 * t); return 0.5 * (1 - np.sign(np.cos(2 * t)) * np.sqrt(max(0.0, 1 - (s + (s - 1 / s) / nh) ** 2)))`,
        `print("as a proportion", inv(est), inv(est - zq * se), inv(est + zq * se))`);
      break;
    }
    case "standardization": {
      const pop = p.population ? s("population") : null;
      L.push(`d = df.copy()`, ...(pop ? [] : [`d["_pop"] = 1.0`]), `popcol = ${pop ?? '"_pop"'}`, `keys = [${s("stratum")}]${p.group ? ` + [${s("group")}]` : ""}`,
        `agg = d.groupby(keys).agg(events=(${s("events")}, "sum"), pop=(popcol, "sum")).reset_index()`,
        `pooled = agg.groupby(${s("stratum")})[["events", "pop"]].sum()`,
        `std_pop = ${p.stdPop ? `d.groupby(${s("stratum")})[${s("stdPop")}].first()` : `pooled["pop"]  # pooled population as the standard`}`,
        `std_rate = ${p.stdRate ? `d.groupby(${s("stratum")})[${s("stdRate")}].first()` : p.refGroup !== undefined && p.group ? `(lambda r: r["events"] / r["pop"])(agg[agg[${s("group")}].astype(str) == ${s("refGroup")}].groupby(${s("stratum")})[["events", "pop"]].sum())  # reference-group rates` : `pooled["events"] / pooled["pop"]  # pooled rates as the standard`}`,
        `w = std_pop / std_pop.sum(); a = ${(1 - conf).toFixed(3)}; mult = ${Number(p.multiplier ?? 100000)}`,
        `for g, sub in (${p.group ? `agg.groupby(${s("group")})` : `[("All", agg)]`}):`,
        `    sub = sub.groupby(${s("stratum")})[["events", "pop"]].sum().reindex(w.index)`,
        `    r = sub["events"] / sub["pop"]; dsr = (w * r).sum(); var = (w ** 2 * sub["events"] / sub["pop"] ** 2).sum(); wm = (w / sub["pop"]).max()`,
        `    lo = st.gamma.ppf(a / 2, dsr ** 2 / var, scale=var / dsr); hi = st.gamma.ppf(1 - a / 2, (dsr + wm) ** 2 / (var + wm ** 2), scale=(var + wm ** 2) / (dsr + wm))`,
        `    O = sub["events"].sum(); E = (sub["pop"] * std_rate).sum()`,
        `    print(g, "direct rate", mult * dsr, (mult * lo, mult * hi), "SMR", O / E, (st.chi2.ppf(a / 2, 2 * O) / (2 * E), st.chi2.ppf(1 - a / 2, 2 * O + 2) / (2 * E)))`);
      break;
    }
    default: L.push(`# No Python template for "${opts.method}" yet. The parameters above fully specify the analysis.`);
  }
  return L.join("\n") + "\n";
}
