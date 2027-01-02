// Runners for the two combined tables a dissertation uses: factors associated with a yes/no outcome (crude and adjusted odds ratios side
// by side) and several yes/no variables in one frequency table. Same contract as run.ts.

import { colIndex, isMissing, nRows } from "../types";
import { yesNoOf } from "../prepare/columns";
import { AnalysisError, completeRows, excludedNote, fmt, fmtP, groupRows, levelLabel, levels, type TableCell } from "./common";
import { wilsonCi } from "./categorical";
import { analyseFactors, isRatio, type Estimate, type Factor } from "./factors";
import { s, type Ctx, type Out } from "./kit";

const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`;

/** "1.52 (1.10 to 2.09)". An odds ratio per unit can sit very near 1, so places are added until the interval has a width. */
function ratioText(e: Estimate | null, dp: number): string {
  if (!e) return "";
  if (e === "reference") return "1 (reference)";
  if (!isRatio(e)) return "Not estimable";
  let k = dp;
  while (k < 4 && (e.lo.toFixed(k) === e.hi.toFixed(k) || Number(e.or.toFixed(k)) === 0)) k++;
  const f = (x: number) => (x >= 1000 ? x.toExponential(1) : x.toFixed(k));
  return `${f(e.or)} (${f(e.lo)} to ${f(e.hi)})`;
}

export function runFactors(c: Ctx): Out {
  const { d, p, conf } = c;
  const outcome = s(p.outcome), factors = p.factors as string[], adjusted = ((p.adjusted as string[]) ?? []).filter((n) => factors.includes(n));
  if (factors.includes(outcome)) throw new AnalysisError("The outcome cannot also be one of the factors.");
  const median = new Set((p.medianVars as string[]) ?? []), dp = Math.round((p.decimals as number) ?? 2), sameRows = p.rows === "same";
  const r = analyseFactors(d, { outcome, event: p.event as string | undefined, factors, adjusted, categorical: p.asCategorical as string[] | undefined, references: p.references as Record<string, string> | undefined, sameRows, conf });
  p.event = r.event; // Recorded with the result, so a later run counts the same answer.
  const yv = d.variables[colIndex(d, outcome)], yLabel = yv.label?.trim() || outcome, col = p.percent === "column";
  const cl = `${Math.round(conf * 100)}% CI`, N = r.yes + r.no, withAdj = adjusted.length > 0;

  // --- The table ---
  const cell = (x: number, of: number) => (of ? `${x.toLocaleString("en-GB")} (${((100 * x) / of).toFixed(1)})` : `${x}`);
  const body: TableCell[][] = [];
  for (const f of r.factors) {
    const adj = (e: Estimate | null, pv: TableCell): TableCell[] => (withAdj ? [e ? ratioText(e, dp) : "", pv] : []);
    if (f.kind === "number") {
      const m = median.has(f.name), sm = (x: NonNullable<Factor["spread"]>["yes"]) => (x.n ? (m ? `${fmt(x.median, 1)} [${fmt(x.q1, 1)}, ${fmt(x.q3, 1)}]` : `${fmt(x.mean, 1)} (${Number.isFinite(x.sd) ? fmt(x.sd, 1) : "-"})`) : "");
      body.push([`${f.label}, ${m ? "median [Q1, Q3]" : "mean (SD)"}`, f.n, f.spread ? sm(f.spread.yes) : "", f.spread ? sm(f.spread.no) : "", ratioText(f.crude, dp), f.test?.p ?? "", ...adj(f.adjusted, f.adjustedP ?? "")]);
      continue;
    }
    const sumY = f.levels.reduce((t, l) => t + l.yes, 0), sumN = f.levels.reduce((t, l) => t + l.no, 0), two = f.levels.length <= 2;
    body.push([f.label, f.n, "", "", f.problem ? "Not estimable" : "", f.test?.p ?? "", ...adj(f.problem ? f.adjusted : null, f.adjustedP ?? "")]);
    for (const l of f.levels) {
      const t = l.yes + l.no;
      // With two categories the p-value is the factor's own, shown once on its heading.
      body.push([`   ${l.label}`, t, cell(l.yes, col ? sumY : t), cell(l.no, col ? sumN : t), f.problem ? "" : ratioText(l.crude, dp), !two && isRatio(l.crude) ? l.crude.p : "", ...adj(f.problem ? null : l.adjusted, !two && isRatio(l.adjusted) ? l.adjusted.p : "")]);
    }
  }
  const tests = new Map<string, string[]>();
  for (const f of r.factors) if (f.test) tests.set(f.test.name, [...(tests.get(f.test.name) ?? []), f.label]);
  const hasNumber = r.factors.some((f) => f.kind === "number"), hasCat = r.factors.some((f) => f.kind === "category"), many = r.factors.some((f) => f.levels.length > 2);
  const notes: string[] = [];
  if (hasCat) notes.push(`${col ? "Column" : "Row"} percentages${hasNumber ? `; ${median.size ? "means (SD) or medians [Q1, Q3]" : "means (SD)"} for numbers` : ""}. n is the number of people with both the outcome and the factor recorded.`);
  notes.push(`Odds ratios are for ${yLabel} = ${r.eventLabel}${hasNumber ? "; for a number, per one unit higher" : ""}.`);
  notes.push(sameRows ? `Crude and adjusted estimates use the same ${people(N)}, with complete data for ${withAdj ? "every variable in the adjusted model" : "every factor"}.` : `Crude estimates use everyone with the outcome and that factor recorded.`);
  if (r.model) notes.push(`The adjusted model has ${people(r.model.n)} (${r.model.events} with the outcome) and contains ${names(r.factors.filter((f) => adjusted.includes(f.name)).map((f) => f.label))}.`);
  notes.push(`Crude p-values: ${[...tests].map(([t, fs]) => `${t} for ${names(fs)}`).join("; ") || "none could be calculated"}.${many ? " The p-value beside a category compares it with the reference category (Wald test)." : ""}${r.model ? " Adjusted p-values: Wald tests." : ""}`);
  const why = new Map<string, string[]>();
  const say = (who: string, e: Estimate | null, where: string) => { if (e && e !== "reference" && !isRatio(e)) { const k = `${e.why}${where}`; why.set(k, [...(why.get(k) ?? []), who]); } };
  for (const f of r.factors) {
    if (f.problem) { say(f.label, { why: f.problem }, ""); continue; }
    if (f.kind === "number") { say(f.label, f.crude, ""); if (!r.modelProblem) say(f.label, f.adjusted, ""); continue; }
    const whole = f.levels.filter((l) => l.crude !== "reference").every((l) => !isRatio(l.crude) && l.crude !== "reference" && l.crude.why === (f.levels.find((x) => x.crude !== "reference")!.crude as { why: string }).why);
    if (whole) say(f.label, f.levels.find((l) => l.crude !== "reference")!.crude, "");
    else for (const l of f.levels) say(`${f.label}: ${l.label}`, l.crude, "");
    if (r.modelProblem) continue;
    if (f.adjusted && !isRatio(f.adjusted) && f.adjusted !== "reference") { if (!whole) say(`${f.label} (adjusted)`, f.adjusted, ""); } else for (const l of f.levels) if (isRatio(l.crude)) say(`${f.label}: ${l.label} (adjusted)`, l.adjusted, "");
  }
  if (why.size) notes.push(`Not estimable: ${[...why].map(([w, who]) => `${names(who)} because ${w}`).join("; ")}.`);
  const head = (lab: string, n: number) => `${yLabel}: ${lab} (N = ${n.toLocaleString("en-GB")})`;
  c.tables.push({
    title: `Factors associated with ${yLabel}`,
    columns: ["Factor", "n", head(r.eventLabel, r.yes), head(r.otherLabel, r.no), `Crude OR (${cl})`, "Crude p", ...(withAdj ? [`Adjusted OR (${cl})`, "Adjusted p"] : [])],
    kinds: ["text", "int", "text", "text", "text", "p", ...(withAdj ? (["text", "p"] as const) : [])], rows: body, notes,
  });
  c.tables.push({
    title: "How each factor was tested", columns: ["Factor", "Used for crude estimate", "Missing", "Reference category", "Test", "Statistic", "df", "p"], kinds: ["text", "int", "int", "text", "text", "num", "int", "p"],
    rows: r.factors.map((f) => [f.label === f.name ? f.name : `${f.label} (${f.name})`, f.n, f.missing, f.kind === "number" ? "Per unit" : f.levels.find((l) => l.value === f.reference)?.label ?? null, f.test?.name ?? null, f.test?.stat ?? null, f.test?.df ?? null, f.test?.p ?? null]),
  });
  if (r.model) c.tables.push({
    title: "Adjusted model", columns: ["N", "Events", "LR chi-square", "df", "p", "Nagelkerke R²", "AUC", "Hosmer-Lemeshow chi-square", "df", "p"], kinds: ["int", "int", "num", "int", "p", "num", "num", "num", "int", "p"],
    rows: [[r.model.n, r.model.events, r.model.lr, r.model.lrDf, r.model.lrP, r.model.nagelkerke, r.model.auc, r.model.hosmer.chi2, r.model.hosmer.df, r.model.hosmer.p]],
  });

  // --- Warnings and checks ---
  if (r.modelProblem) c.warnings.push({ level: "warning", text: `${r.modelProblem} The crude results are not affected.` });
  for (const x of r.model?.setAside ?? []) c.warnings.push({ level: "warning", text: `${x.factor}: ${x.all ? "everyone" : "no one"} in "${x.level}" has the outcome, so the adjusted model leaves out ${x.n === 1 ? "that person" : `those ${x.n} people`}. Group small categories to keep them in (Prepare with AI can do this).` });
  for (const f of r.factors) {
    if (f.kind !== "category" || f.problem || !f.reference) continue;
    const size = (l: { yes: number; no: number }) => l.yes + l.no, ref = f.levels.find((l) => l.value === f.reference)!, big = [...f.levels].sort((a, b) => size(b) - size(a))[0];
    if (big !== ref && (size(ref) < 10 || Math.min(ref.yes, ref.no) < 5) && size(big) >= 2 * size(ref) && Math.min(big.yes, big.no) > Math.min(ref.yes, ref.no)) c.warnings.push({ level: "warning", text: `${f.label} is compared with "${ref.label}", which has only ${people(size(ref))} (${ref.yes} with the outcome), so its odds ratios are imprecise. A larger reference category, such as "${big.label}" (${size(big)}), would be steadier.` });
  }
  const chiSmall = r.factors.filter((f) => f.test?.name.includes("small expected"));
  if (chiSmall.length) c.warnings.push({ level: "warning", text: `${names(chiSmall.map((f) => f.label))}: expected counts are small and the table is too large for Fisher's exact test, so the chi-square p-value may be inaccurate. Group small categories.` });
  if (r.model) {
    const epv = Math.min(r.model.events, r.model.n - r.model.events) / r.model.coefficients;
    c.assumptions.push({ name: "Events per variable", detail: `${fmt(epv, 1)} events (in the smaller outcome group) for each of the ${r.model.coefficients} coefficients in the adjusted model.${epv < 10 ? " Fewer than 10: the adjusted estimates may be biased and unstable." : ""}`, status: epv < 10 ? "violated" : "met" });
    if (epv < 10) c.warnings.push({ level: "warning", text: `The adjusted model has only ${fmt(epv, 1)} events for each coefficient. About 10 is the usual minimum, so adjust for fewer factors or group categories.` });
    c.assumptions.push({ name: "Calibration (Hosmer-Lemeshow)", detail: Number.isFinite(r.model.hosmer.p) ? `Chi-square = ${fmt(r.model.hosmer.chi2)}, df = ${r.model.hosmer.df}, p = ${fmtP(r.model.hosmer.p)}. A small p suggests poor calibration.` : "Too few risk groups to compute.", status: Number.isFinite(r.model.hosmer.p) ? (r.model.hosmer.p < 0.05 ? "violated" : "met") : "check" });
    c.assumptions.push({ name: "Multicollinearity", detail: `Largest VIF = ${fmt(r.model.maxVif)}.`, status: r.model.maxVif > 10 ? "violated" : r.model.maxVif > 5 ? "check" : "met" });
  }
  if (hasNumber) c.assumptions.push({ name: "Linearity in the log-odds", detail: "For each number, the log-odds should change linearly. Group it into bands if they do not.", status: "check" });
  c.assumptions.push({ name: "Independence", detail: "Each row is a different person. Two eyes of one person, repeated visits or matched pairs need GEE.", status: "check" });
  c.warnings.push(...excludedNote(nRows(d), completeRows(d, [outcome]).length, [yLabel]));

  // --- For charts, reporting and the next step ---
  const bars = (pick: (x: { crude: Estimate; adjusted: Estimate | null }) => Estimate | null) => r.factors.flatMap((f) => (f.kind === "number" ? [{ label: f.label, e: pick(f) }] : f.levels.map((l) => ({ label: `${f.label}: ${l.label}`, e: pick(l) }))))
    .flatMap(({ label, e }) => (isRatio(e) ? [{ label, est: e.or, lo: e.lo, hi: e.hi }] : []));
  for (const [title, rows] of [["Crude odds ratios", bars((x) => x.crude)], ["Adjusted odds ratios", bars((x) => x.adjusted)]] as const) if (rows.length) c.charts.push({ kind: "forest", title, rows, ref: 1, log: true, xLabel: `Odds ratio (${cl}, log scale)` });
  Object.assign(c.key, { n: N, events: r.yes, ...(r.model ? { n_adjusted: r.model.n, events_adjusted: r.model.events } : {}) });
  for (const f of r.factors) {
    c.key[`p_crude_${f.name}`] = f.test?.p ?? null;
    c.key[`coefficients_${f.name}`] = f.problem ? 0 : f.kind === "number" ? 1 : f.levels.length - 1;
    if (withAdj && adjusted.includes(f.name)) c.key[`p_adjusted_${f.name}`] = f.adjustedP;
    for (const [k, e] of f.kind === "number" ? [[f.name, f] as const] : f.levels.map((l) => [`${f.name}=${l.label}`, l] as const)) {
      if (isRatio(e.crude)) c.key[`or_crude_${k}`] = e.crude.or;
      if (isRatio(e.adjusted)) c.key[`or_adjusted_${k}`] = e.adjusted.or;
    }
  }

  // --- Methods text, with how the adjusted factors were chosen read from the results, never taken on trust ---
  const cut = p.cutoff as number | undefined, label = (n: string) => r.factors.find((f) => f.name === n)!.label;
  let chosen = "";
  if (withAdj && cut !== undefined) {
    const under = r.factors.filter((f) => f.test && f.test.p < cut), inModel = new Set(adjusted);
    const byP = under.filter((f) => inModel.has(f.name)), kept = r.factors.filter((f) => inModel.has(f.name) && !byP.includes(f)), left = under.filter((f) => !inModel.has(f.name));
    chosen = `${byP.length ? ` Factors with a crude p-value below ${fmt(cut, 2)} were considered for the adjusted model, and ${names(byP.map((f) => f.label))} ${byP.length === 1 ? "was" : "were"} included.` : ""}${kept.length ? ` ${names(kept.map((f) => f.label))} ${kept.length === 1 ? "was" : "were"} included regardless of the crude p-value.` : ""}${left.length ? ` ${names(left.map((f) => f.label))} ${left.length === 1 ? "was" : "were"} below the cut-off but not included.` : ""}`;
  }
  const exact = tests.has("Fisher's exact test"), chi = [...tests.keys()].some((t) => t.startsWith("Chi-square"));
  const how = [chi || exact ? `categories were compared with ${names([...(chi ? ["the chi-square test"] : []), ...(exact ? ["Fisher's exact test (where more than 20% of expected counts were below 5 or any was below 1)"] : [])])}` : "", hasNumber ? "numbers were tested in a logistic regression with that factor alone" : ""].filter(Boolean);
  const methodsText = `The association of each factor with ${yLabel} (${r.eventLabel}) was first examined on its own: ${names(how) || "no factor could be tested"}. Crude odds ratios with ${cl}s are from logistic regression with one factor at a time.${chosen}${withAdj ? ` Adjusted odds ratios are from one multivariable binary logistic regression containing ${names(adjusted.map(label))}, with Wald ${cl}s.` : ""} ${sameRows ? `All estimates use the people with complete data for ${withAdj ? "the adjusted model" : "every factor"}.` : `Each crude estimate uses everyone with that factor recorded${withAdj ? "; the adjusted model uses people with complete data for all its variables" : ""}.`}`;
  return { title: `Factors associated with ${yLabel}`, methodsText, used: N, total: nRows(d) };
}

// --- Several yes/no variables in one table ------------------------------------------------------------------------------------------

export function runFindings(c: Ctx): Out {
  const { d, p, conf } = c;
  const list = p.variables as string[], by = p.by as string | undefined, want = (p.counted as Record<string, string>) ?? {};
  if (by && list.includes(by)) throw new AnalysisError(`"${by}" splits the table, so it cannot also be a row of it.`);
  const base = completeRows(d, by ? [by] : []), groups = by ? groupRows(d, colIndex(d, by), base) : [];
  if (groups.length > 12) throw new AnalysisError(`${by} has ${groups.length} categories; the table is readable with at most 12 groups.`);
  const rowsOut = list.map((name) => {
    const j = colIndex(d, name), v = d.variables[j], present = (rows: number[]) => rows.filter((i) => !isMissing(v, d.columns[j][i]));
    const lv = levels(d, j, present(base)), yn = yesNoOf(v, lv.map((value) => ({ value })));
    let yes = want[name] !== undefined ? [want[name]] : yn?.yes ?? null;
    // Only "no" answers in the column: nobody has it, which is a result.
    if (!yes && !lv.length) yes = [];
    if (!yes) throw new AnalysisError(`"${v.label || name}" is not a yes/no variable. Choose which of its answers to count, or leave it out.`);
    const unknown = new Set(want[name] !== undefined ? [] : yn?.unknown ?? []);
    const count = (rows: number[]) => { const k = present(rows).map((i) => String(d.columns[j][i])).filter((x) => !unknown.has(x)); return { yes: k.filter((x) => yes!.includes(x)).length, n: k.length }; };
    return { name, label: v.label?.trim() || name, counted: yes.map((x) => levelLabel(v, x)).join(", ") || "Yes", all: count(base), groups: groups.map((g) => count(g.rows)) };
  });
  if (p.order === "frequency") rowsOut.sort((a, b) => b.all.yes / (b.all.n || 1) - a.all.yes / (a.all.n || 1));
  const cell = (x: { yes: number; n: number }) => (x.n ? `${x.yes.toLocaleString("en-GB")} (${((100 * x.yes) / x.n).toFixed(1)})` : "-"), cl = `${Math.round(conf * 100)}% CI`;
  const gv = by ? d.variables[colIndex(d, by)] : null;
  const counted = rowsOut.filter((r) => !/^(yes|1|y|true)$/i.test(r.counted));
  const full = rowsOut.every((r) => r.all.n === base.length);
  c.tables.push({
    title: by ? `Findings by ${gv!.label?.trim() || by}` : "Findings",
    columns: ["Variable", "n", by ? "All, n (%)" : "n (%)", ...(p.ci ? [`${cl} (%)`] : []), ...groups.map((g) => `${levelLabel(gv!, g.level)} (N = ${g.rows.length}), n (%)`)],
    kinds: ["text", "int", "text", ...(p.ci ? (["text"] as const) : []), ...groups.map(() => "text" as const)],
    rows: rowsOut.map((r) => [r.label, r.all.n, cell(r.all), ...(p.ci ? [r.all.n ? (() => { const w = wilsonCi(r.all.yes, r.all.n, conf); return `${(100 * w.lower).toFixed(1)} to ${(100 * w.upper).toFixed(1)}`; })() : "-"] : []), ...r.groups.map(cell)]),
    notes: [`n is the number of people with an answer recorded; percentages are of that number. One person can have more than one, so the rows do not add up to 100%.`, ...(counted.length ? [`Counted: ${counted.map((r) => `${r.label} = ${r.counted}`).join("; ")}.`] : [])],
  });
  c.charts.push({ kind: "bar", title: "Percentage with each", categories: rowsOut.map((r) => r.label), series: [{ name: "%", values: rowsOut.map((r) => (r.all.n ? (100 * r.all.yes) / r.all.n : 0)) }], yLabel: "%" });
  for (const r of rowsOut) { c.key[`n_${r.name}`] = r.all.yes; c.key[`percent_${r.name}`] = r.all.n ? (100 * r.all.yes) / r.all.n : null; }
  if (!full) c.warnings.push({ level: "note", text: "Some variables have missing answers, so their percentages are of different numbers of people (see n)." });
  if (by) c.warnings.push(...excludedNote(nRows(d), base.length, [by]));
  return { title: by ? `Frequencies of ${rowsOut.length} yes/no variables by ${by}` : `Frequencies of ${rowsOut.length} yes/no variables`, methodsText: `Yes/no variables were summarised as counts and percentages of those with an answer recorded${by ? `, overall and by ${gv!.label?.trim() || by}` : ""}.${p.ci ? ` Confidence intervals for percentages use the Wilson score method.` : ""}`, used: base.length, total: nRows(d) };
}
