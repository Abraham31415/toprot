// Runners for the combined tables a dissertation uses: factors associated with an outcome (crude and adjusted estimates side by side,
// as odds ratios, prevalence ratios, differences in means or hazard ratios) and several yes/no variables in one frequency table.
// Same contract as run.ts.

import { DEFAULT_CUTOFF, ruleOf } from "./adjust";
import { colIndex, isMissing, nRows } from "../types";
import { yesNoOf } from "../prepare/columns";
import { AnalysisError, completeRows, excludedNote, fmt, fmtP, groupRows, levelLabel, levels, type TableCell } from "./common";
import { wilsonCi } from "./categorical";
import { analyseFactors, isRatio, type Estimate, type Factor, type Measure } from "./factors";
import { s, type Ctx, type Out } from "./kit";

const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`;

/** How each measure is named in the table, the notes and the methods text. */
const WORDS: Record<Measure, { short: string; many: string; model: string; scale: string }> = {
  or: { short: "OR", many: "odds ratios", model: "binary logistic regression", scale: "log-odds" },
  pr: { short: "PR", many: "prevalence ratios", model: "Poisson regression with robust (sandwich) standard errors", scale: "log of the prevalence" },
  beta: { short: "β", many: "differences in means", model: "linear regression", scale: "mean" },
  hr: { short: "HR", many: "hazard ratios", model: "Cox proportional hazards regression (Breslow method for ties)", scale: "log-hazard" },
};

/** "1.52 (1.10 to 2.09)". An estimate per unit can sit very near its null value, so places are added until the interval has a width. */
function estText(e: Estimate | null, dp: number, ratio: boolean): string {
  if (!e) return "";
  if (e === "reference") return ratio ? "1 (reference)" : "0 (reference)";
  if (!isRatio(e)) return "Not estimable";
  let k = dp;
  while (k < 4 && (e.lo.toFixed(k) === e.hi.toFixed(k) || (ratio && Number(e.est.toFixed(k)) === 0))) k++;
  const f = (x: number) => (ratio && x >= 1000 ? x.toExponential(1) : (Object.is(Number(x.toFixed(k)), -0) ? 0 : x).toFixed(k));
  return `${f(e.est)} (${f(e.lo)} to ${f(e.hi)})`;
}

export const runFactors = (c: Ctx): Out => factorsTable(c, "or");
export const runPrevalenceRatios = (c: Ctx): Out => factorsTable(c, "pr");
export const runContinuousFactors = (c: Ctx): Out => factorsTable(c, "beta");
export const runHazardRatios = (c: Ctx): Out => factorsTable(c, "hr");

function factorsTable(c: Ctx, measure: Measure): Out {
  const { d, p, conf } = c;
  const W = WORDS[measure], ratio = measure !== "beta", binary = measure !== "beta";
  const outcome = s(p.outcome), time = measure === "hr" ? s(p.time) : undefined, factors = p.factors as string[];
  if (factors.includes(outcome)) throw new AnalysisError("The outcome cannot also be one of the factors.");
  if (time && (factors.includes(time) || time === outcome)) throw new AnalysisError("The follow-up time cannot also be the outcome or one of the factors.");
  const median = new Set((p.medianVars as string[]) ?? []), dp = Math.round((p.decimals as number) ?? 2), sameRows = p.rows === "same";
  const base = { outcome, time, measure, event: binary ? (p.event as string | undefined) : undefined, factors, categorical: p.asCategorical as string[] | undefined, references: p.references as Record<string, string> | undefined, conf };
  // "Adjust for": all factors, those below a crude p-value cut-off (read from a crude-only run, each factor with everyone who has it
  // recorded), or the set chosen in the form. The set used is written back, so the saved settings show what the model held.
  const rule = ruleOf(p), cutoff = rule === "p" ? ((p.cutoff as number | undefined) ?? DEFAULT_CUTOFF) : (p.cutoff as number | undefined);
  let adjusted = ((p.adjusted as string[]) ?? []).filter((n) => factors.includes(n));
  if (rule === "all") adjusted = [...factors];
  if (rule === "p") { const crude = analyseFactors(d, { ...base, adjusted: [] }); adjusted = crude.factors.filter((f) => !f.problem && f.test && f.test.p < cutoff!).map((f) => f.name); }
  p.adjusted = adjusted;
  if (rule === "p") p.cutoff = cutoff;
  const r = analyseFactors(d, { ...base, adjusted, sameRows });
  if (binary) p.event = r.event; // Recorded with the result, so a later run counts the same answer.
  const yv = d.variables[colIndex(d, outcome)], yLabel = yv.label?.trim() || outcome, col = p.percent === "column";
  const tv = time ? d.variables[colIndex(d, time)] : null, tLabel = tv ? tv.label?.trim() || tv.name : "";
  const cl = `${Math.round(conf * 100)}% CI`, N = r.yes + r.no, withAdj = adjusted.length > 0;
  const est = (e: Estimate | null) => estText(e, dp, ratio);

  // --- The table ---
  const cell = (x: number, of: number) => (of ? `${x.toLocaleString("en-GB")} (${((100 * x) / of).toFixed(1)})` : `${x}`);
  const meanSd = (x: NonNullable<Factor["spread"]>["yes"], m = false) => (x.n ? (m ? `${fmt(x.median, 1)} [${fmt(x.q1, 1)}, ${fmt(x.q3, 1)}]` : `${fmt(x.mean, 1)} (${Number.isFinite(x.sd) ? fmt(x.sd, 1) : "-"})`) : "");
  // or and pr: n (%) with and without the outcome; hr: events n (%); beta: the outcome's mean (SD).
  const middle = measure === "or" || measure === "pr" ? 2 : 1;
  const body: TableCell[][] = [];
  for (const f of r.factors) {
    const adj = (e: Estimate | null, pv: TableCell): TableCell[] => (withAdj ? [e ? est(e) : "", pv] : []);
    if (f.kind === "number") {
      const m = median.has(f.name);
      const mid: TableCell[] = middle === 2 ? [f.spread ? meanSd(f.spread.yes, m) : "", f.spread ? meanSd(f.spread.no, m) : ""] : measure === "hr" ? [f.spread ? cell(f.spread.yes.n, f.n) : ""] : [""];
      body.push([middle === 2 ? `${f.label}, ${m ? "median [Q1, Q3]" : "mean (SD)"}` : `${f.label}, per unit`, f.n, ...mid, est(f.crude), f.test?.p ?? "", ...adj(f.adjusted, f.adjustedP ?? "")]);
      continue;
    }
    const sumY = f.levels.reduce((t, l) => t + l.yes, 0), sumN = f.levels.reduce((t, l) => t + l.no, 0), two = f.levels.length <= 2;
    body.push([f.label, f.n, ...Array<TableCell>(middle).fill(""), f.problem ? "Not estimable" : "", f.test?.p ?? "", ...adj(f.problem ? f.adjusted : null, f.adjustedP ?? "")]);
    for (const l of f.levels) {
      const t = l.yes + l.no;
      const mid: TableCell[] = middle === 2 ? [cell(l.yes, col ? sumY : t), cell(l.no, col ? sumN : t)] : measure === "hr" ? [cell(l.yes, t)] : [l.y ? meanSd(l.y) : ""];
      // With two categories the p-value is the factor's own, shown once on its heading.
      body.push([`   ${l.label}`, t, ...mid, f.problem ? "" : est(l.crude), !two && isRatio(l.crude) ? l.crude.p : "", ...adj(f.problem ? null : l.adjusted, !two && isRatio(l.adjusted) ? l.adjusted.p : "")]);
    }
  }
  const tests = new Map<string, string[]>();
  for (const f of r.factors) if (f.test) tests.set(f.test.name, [...(tests.get(f.test.name) ?? []), f.label]);
  const hasNumber = r.factors.some((f) => f.kind === "number"), hasCat = r.factors.some((f) => f.kind === "category"), many = r.factors.some((f) => f.levels.length > 2);
  const notes: string[] = [];
  const nIs = "n is the number of people with both the outcome and the factor recorded.";
  if (measure === "or" || measure === "pr") { if (hasCat) notes.push(`${col ? "Column" : "Row"} percentages${hasNumber ? `; ${median.size ? "means (SD) or medians [Q1, Q3]" : "means (SD)"} for numbers` : ""}. ${nIs}`); }
  else if (measure === "hr") notes.push(`Events, n (%): people with ${yLabel} = ${r.eventLabel}, of n. ${nIs}`);
  else if (hasCat) notes.push(`Mean (SD) of ${yLabel} in each category. ${nIs}`);
  notes.push(measure === "beta" ? `Differences in mean ${yLabel} compared with the reference category${hasNumber ? "; for a number, per one unit higher" : ""}.`
    : `${W.many[0].toUpperCase()}${W.many.slice(1)} are for ${yLabel} = ${r.eventLabel}${measure === "hr" ? `, with follow-up time ${tLabel}` : ""}${hasNumber ? "; for a number, per one unit higher" : ""}.`);
  notes.push(sameRows ? `Crude and adjusted estimates use the same ${people(N)}, with complete data for ${withAdj ? "every variable in the adjusted model" : "every factor"}.` : `Crude estimates use everyone with the outcome and that factor recorded.`);
  if (r.model) notes.push(`The adjusted model has ${people(r.model.n)}${binary ? ` (${r.model.events} with ${measure === "hr" ? "the event" : "the outcome"})` : ""} and contains ${names(r.factors.filter((f) => adjusted.includes(f.name)).map((f) => f.label))}.`);
  const waldName = measure === "beta" ? "t-test" : "Wald test";
  notes.push(`Crude p-values: ${[...tests].map(([t, fs]) => `${t} for ${names(fs)}`).join("; ") || "none could be calculated"}.${many ? ` The p-value beside a category compares it with the reference category (${waldName}).` : ""}${r.model ? ` Adjusted p-values: ${measure === "beta" ? "t-tests, and F tests for a factor with several categories" : "Wald tests"}.` : ""}`);
  const why = new Map<string, string[]>();
  const say = (who: string, e: Estimate | null, where: string) => { if (e && e !== "reference" && !isRatio(e)) { const k = `${e.why}${where}`; why.set(k, [...(why.get(k) ?? []), who]); } };
  for (const f of r.factors) {
    if (f.problem) { say(f.label, { why: f.problem }, ""); continue; }
    if (f.kind === "number") { say(f.label, f.crude, ""); if (!r.modelProblem) say(f.label, f.adjusted, ""); continue; }
    const first = f.levels.find((x) => x.crude !== "reference");
    const whole = !!first && f.levels.filter((l) => l.crude !== "reference").every((l) => !isRatio(l.crude) && l.crude !== "reference" && l.crude.why === (first.crude as { why: string }).why);
    if (whole) say(f.label, first!.crude, "");
    else for (const l of f.levels) say(`${f.label}: ${l.label}`, l.crude, "");
    if (r.modelProblem) continue;
    if (f.adjusted && !isRatio(f.adjusted) && f.adjusted !== "reference") { if (!whole) say(`${f.label} (adjusted)`, f.adjusted, ""); } else for (const l of f.levels) if (isRatio(l.crude)) say(`${f.label}: ${l.label} (adjusted)`, l.adjusted, "");
  }
  if (why.size) notes.push(`Not estimable: ${[...why].map(([w, who]) => `${names(who)} because ${measure === "hr" ? w.replace(/has the outcome/g, "has the event") : w}`).join("; ")}.`);
  const head = (lab: string, n: number) => `${yLabel}: ${lab} (N = ${n.toLocaleString("en-GB")})`;
  const midCols = measure === "or" || measure === "pr" ? [head(r.eventLabel, r.yes), head(r.otherLabel, r.no)] : measure === "hr" ? [`${yLabel}: ${r.eventLabel}, n (%)`] : [`${yLabel}, mean (SD)`];
  const title = measure === "hr" ? `Factors associated with time to ${yLabel}` : measure === "pr" ? `Factors associated with ${yLabel}: prevalence ratios` : `Factors associated with ${yLabel}`;
  c.tables.push({
    title, columns: ["Factor", "n", ...midCols, `Crude ${W.short} (${cl})`, "Crude p", ...(withAdj ? [`Adjusted ${W.short} (${cl})`, "Adjusted p"] : [])],
    kinds: ["text", "int", ...midCols.map(() => "text" as const), "text", "p", ...(withAdj ? (["text", "p"] as const) : [])], rows: body, notes,
  });
  c.tables.push({
    title: "How each factor was tested", columns: ["Factor", "Used for crude estimate", "Missing", "Reference category", "Test", "Statistic", "df", "p"], kinds: ["text", "int", "int", "text", "text", "num", "int", "p"],
    rows: r.factors.map((f) => [f.label === f.name ? f.name : `${f.label} (${f.name})`, f.n, f.missing, f.kind === "number" ? "Per unit" : f.levels.find((l) => l.value === f.reference)?.label ?? null, f.test?.name ?? null, f.test?.stat ?? null, f.test?.df ?? null, f.test?.p ?? null]),
  });
  const m = r.model;
  if (m) {
    if (measure === "or") c.tables.push({ title: "Adjusted model", columns: ["N", "Events", "LR chi-square", "df", "p", "Nagelkerke R²", "AUC", "Hosmer-Lemeshow chi-square", "df", "p"], kinds: ["int", "int", "num", "int", "p", "num", "num", "num", "int", "p"], rows: [[m.n, m.events, m.lr!, m.lrDf!, m.lrP!, m.nagelkerke!, m.auc!, m.hosmer!.chi2, m.hosmer!.df, m.hosmer!.p]] });
    if (measure === "pr") c.tables.push({ title: "Adjusted model", columns: ["N", "With the outcome", "Coefficients", "AIC"], kinds: ["int", "int", "int", "num"], rows: [[m.n, m.events, m.coefficients, m.aic!]] });
    if (measure === "beta") c.tables.push({ title: "Adjusted model", columns: ["N", "R²", "Adjusted R²", "F", "df", "Residual df", "p"], kinds: ["int", "num", "num", "num", "int", "int", "p"], rows: [[m.n, m.r2!, m.adjR2!, m.f!, m.fDf![0], m.fDf![1], m.fP!]] });
    if (measure === "hr") c.tables.push({ title: "Adjusted model", columns: ["N", "Events", "LR chi-square", "df", "p", "Harrell's C"], kinds: ["int", "int", "num", "int", "p", "num"], rows: [[m.n, m.events, m.lr!, m.lrDf!, m.lrP!, m.cIndex!]] });
  }

  // --- Warnings and checks ---
  if (r.modelProblem) c.warnings.push({ level: "warning", text: `${r.modelProblem} The crude results are not affected.` });
  const has = measure === "hr" ? "the event" : "the outcome";
  // One warning for a category left out of both the crude and the adjusted estimates.
  const crudeGone = new Set(r.factors.flatMap((f) => (f.crudeSetAside ?? []).map((x) => `${f.label}\u0000${x.level}`)));
  const them = (n: number) => (n === 1 ? "that person" : `those ${n} people`);
  for (const x of m?.setAside ?? []) c.warnings.push({ level: "warning", text: `${x.factor}: ${x.all ? "everyone" : "no one"} in "${x.level}" has ${has}, so ${crudeGone.has(`${x.factor}\u0000${x.level}`) ? `the crude and adjusted ${W.many} leave out` : "the adjusted model leaves out"} ${them(x.n)}. Group small categories to keep them in (Prepare with AI can do this).` });
  const inModel = new Set((m?.setAside ?? []).map((x) => `${x.factor}\u0000${x.level}`));
  for (const f of r.factors) for (const x of f.crudeSetAside ?? []) if (!inModel.has(`${f.label}\u0000${x.level}`)) c.warnings.push({ level: "warning", text: `${f.label}: no one in "${x.level}" has ${has}, so its crude ${W.many} leave out ${them(x.n)}. Group small categories to keep them in (Prepare with AI can do this).` });
  for (const f of r.factors) {
    if (f.kind !== "category" || f.problem || !f.reference) continue;
    const size = (l: { yes: number; no: number }) => l.yes + l.no, ref = f.levels.find((l) => l.value === f.reference)!, big = [...f.levels].sort((a, b) => size(b) - size(a))[0];
    const thin = binary ? (size(ref) < 10 || Math.min(ref.yes, ref.no) < 5) && Math.min(big.yes, big.no) > Math.min(ref.yes, ref.no) : size(ref) < 10;
    if (big !== ref && thin && size(big) >= 2 * size(ref)) c.warnings.push({ level: "warning", text: `${f.label} is compared with "${ref.label}", which has only ${people(size(ref))}${binary ? ` (${ref.yes} with ${has})` : ""}, so its estimates are imprecise. A larger reference category, such as "${big.label}" (${size(big)}), would be steadier.` });
  }
  const chiSmall = r.factors.filter((f) => f.test?.name.includes("small expected"));
  if (chiSmall.length) c.warnings.push({ level: "warning", text: `${names(chiSmall.map((f) => f.label))}: expected counts are small and the table is too large for Fisher's exact test, so the chi-square p-value may be inaccurate. Group small categories.` });
  if (m) {
    const per = measure === "beta" ? m.n / m.coefficients : measure === "hr" ? m.events / m.coefficients : Math.min(m.events, m.n - m.events) / m.coefficients;
    const unit = measure === "beta" ? "people" : measure === "hr" ? "events" : "events (in the smaller outcome group)";
    c.assumptions.push({ name: measure === "beta" ? "People per variable" : "Events per variable", detail: `${fmt(per, 1)} ${unit} for each of the ${m.coefficients} coefficients in the adjusted model.${per < 10 ? " Fewer than 10: the adjusted estimates may be biased and unstable." : ""}`, status: per < 10 ? "violated" : "met" });
    if (per < 10) c.warnings.push({ level: "warning", text: `The adjusted model has only ${fmt(per, 1)} ${measure === "beta" ? "people" : "events"} for each coefficient. About 10 is the usual minimum, so your data support about ${Math.floor(per * m.coefficients / 10)} coefficient${Math.floor(per * m.coefficients / 10) === 1 ? "" : "s"}: adjust for fewer factors or group categories.` });
    if (m.hosmer) c.assumptions.push({ name: "Calibration (Hosmer-Lemeshow)", detail: Number.isFinite(m.hosmer.p) ? `Chi-square = ${fmt(m.hosmer.chi2)}, df = ${m.hosmer.df}, p = ${fmtP(m.hosmer.p)}. A small p suggests poor calibration.` : "Too few risk groups to compute.", status: Number.isFinite(m.hosmer.p) ? (m.hosmer.p < 0.05 ? "violated" : "met") : "check" });
    if (m.breuschPagan) c.assumptions.push({ name: "Constant variance (Breusch-Pagan)", detail: `LM = ${fmt(m.breuschPagan.stat)}, df = ${m.breuschPagan.df}, p = ${fmtP(m.breuschPagan.p)}.${m.breuschPagan.p < 0.05 ? " The spread of the residuals changes; Linear regression with robust (HC3) standard errors gives safer p-values." : ""}`, status: m.breuschPagan.p < 0.05 ? "violated" : "met" });
    if (measure === "hr") c.assumptions.push(m.ph ? { name: "Proportional hazards (Schoenfeld residuals)", detail: `Global chi-square = ${fmt(m.ph.chi2)}, df = ${m.ph.df}, p = ${fmtP(m.ph.p)}.${m.ph.worst && m.ph.worst.p < 0.05 ? ` ${m.ph.worst.label} departs most (p = ${fmtP(m.ph.worst.p)}); its hazard ratio changes over follow-up.` : ""}`, status: m.ph.p < 0.05 ? "violated" : "met" } : { name: "Proportional hazards", detail: "Could not be tested; check Kaplan-Meier curves for crossing.", status: "check" });
    c.assumptions.push({ name: "Multicollinearity", detail: `Largest VIF = ${fmt(m.maxVif)}.`, status: m.maxVif > 10 ? "violated" : m.maxVif > 5 ? "check" : "met" });
  }
  if (measure === "beta") c.assumptions.push({ name: "Residuals", detail: "The residuals should be roughly normal with the same spread at every fitted value; Linear regression shows the plots.", status: "check" });
  if (hasNumber) c.assumptions.push({ name: measure === "beta" ? "Linearity" : `Linearity in the ${W.scale}`, detail: `For each number, the ${W.scale} should change linearly. Group it into bands if it does not.`, status: "check" });
  c.assumptions.push({ name: "Independence", detail: "Each row is a different person. Two eyes of one person, repeated visits or matched pairs need GEE.", status: "check" });
  const needed = [outcome, ...(time ? [time] : [])];
  c.warnings.push(...excludedNote(nRows(d), completeRows(d, needed).length, [yLabel, ...(time ? [tLabel] : [])]));

  // --- For charts, reporting and the next step ---
  const bars = (pick: (x: { crude: Estimate; adjusted: Estimate | null }) => Estimate | null) => r.factors.flatMap((f) => (f.kind === "number" ? [{ label: f.label, e: pick(f) }] : f.levels.map((l) => ({ label: `${f.label}: ${l.label}`, e: pick(l) }))))
    .flatMap(({ label, e }) => (isRatio(e) ? [{ label, est: e.est, lo: e.lo, hi: e.hi }] : []));
  const cap = `${W.many[0].toUpperCase()}${W.many.slice(1)}`;
  for (const [t, rows] of [[`Crude ${W.many}`, bars((x) => x.crude)], [`Adjusted ${W.many}`, bars((x) => x.adjusted)]] as const) if (rows.length) c.charts.push({ kind: "forest", title: t, rows, ref: ratio ? 1 : 0, log: ratio, xLabel: ratio ? `${cap.replace(/s$/, "")} (${cl}, log scale)` : `Difference in mean ${yLabel} (${cl})` });
  c.key.adjust_rule = rule;
  Object.assign(c.key, { n: N, ...(binary ? { events: r.yes } : {}), ...(m ? { n_adjusted: m.n, ...(binary ? { events_adjusted: m.events } : {}) } : {}) });
  for (const f of r.factors) {
    c.key[`p_crude_${f.name}`] = f.test?.p ?? null;
    c.key[`coefficients_${f.name}`] = f.problem ? 0 : f.kind === "number" ? 1 : f.levels.length - 1;
    if (withAdj && adjusted.includes(f.name)) c.key[`p_adjusted_${f.name}`] = f.adjustedP;
    for (const [k, e] of f.kind === "number" ? [[f.name, f] as const] : f.levels.map((l) => [`${f.name}=${l.label}`, l] as const)) {
      if (isRatio(e.crude)) c.key[`${measure}_crude_${k}`] = e.crude.est;
      if (isRatio(e.adjusted)) c.key[`${measure}_adjusted_${k}`] = e.adjusted.est;
    }
  }

  // --- Methods text, with how the adjusted factors were chosen read from the results, never taken on trust ---
  const cut = cutoff, label = (n: string) => r.factors.find((f) => f.name === n)!.label;
  let chosen = "";
  if (rule === "protocol" && withAdj) chosen = ` The adjusted model held the main exposure and the confounders named in the study protocol, chosen before the data were analysed.`;
  if (rule === "all" && withAdj) chosen = ` All factors were entered together in the adjusted model.`;
  if (rule === "p" && !withAdj) chosen = ` No factor had a crude p-value below ${fmt(cut!, 2)}, so no adjusted model was fitted.`;
  if (withAdj && cut !== undefined && (rule === "p" || rule === "pick")) {
    const under = r.factors.filter((f) => f.test && f.test.p < cut), inModel = new Set(adjusted);
    const byP = under.filter((f) => inModel.has(f.name)), kept = r.factors.filter((f) => inModel.has(f.name) && !byP.includes(f)), left = under.filter((f) => !inModel.has(f.name));
    chosen = `${byP.length ? ` Factors with a crude p-value below ${fmt(cut, 2)} were considered for the adjusted model, and ${names(byP.map((f) => f.label))} ${byP.length === 1 ? "was" : "were"} included.` : ""}${kept.length ? ` ${names(kept.map((f) => f.label))} ${kept.length === 1 ? "was" : "were"} included regardless of the crude p-value.` : ""}${left.length ? ` ${names(left.map((f) => f.label))} ${left.length === 1 ? "was" : "were"} below the cut-off but not included.` : ""}`;
  }
  const has2 = (t: string) => [...tests.keys()].some((k) => k.startsWith(t));
  const catTests = measure === "beta" ? [...(has2("t-test (equal") ? ["the t-test"] : []), ...(has2("One-way") ? ["one-way ANOVA"] : [])]
    : measure === "hr" ? (has2("Log-rank") ? ["the log-rank test"] : [])
    : [...(has2("Chi-square") ? ["the chi-square test"] : []), ...(has2("Fisher") ? ["Fisher's exact test (where more than 20% of expected counts were below 5 or any was below 1)"] : [])];
  const how = [catTests.length ? `categories were compared with ${names(catTests)}` : "", hasNumber ? `numbers were tested in ${measure === "beta" ? "a linear" : measure === "hr" ? "a Cox" : measure === "pr" ? "a Poisson" : "a logistic"} regression with that factor alone` : ""].filter(Boolean);
  const what = measure === "beta" ? `${yLabel}` : measure === "hr" ? `time to ${yLabel} (${r.eventLabel}), with follow-up time ${tLabel},` : `${yLabel} (${r.eventLabel})`;
  const crudeFrom = measure === "or" ? "logistic regression" : W.model;
  const methodsText = `The association of each factor with ${what} was first examined on its own: ${names(how) || "no factor could be tested"}. Crude ${W.many} with ${cl}s are from ${crudeFrom} with one factor at a time.${chosen}${withAdj ? ` Adjusted ${W.many} are from one multivariable ${measure === "or" ? "binary logistic regression" : measure === "beta" ? "linear regression" : measure === "pr" ? "Poisson regression with robust (sandwich) standard errors" : "Cox proportional hazards regression"} containing ${names(adjusted.map(label))}, with ${measure === "beta" ? "" : "Wald "}${cl}s.` : ""} ${sameRows ? `All estimates use the people with complete data for ${withAdj ? "the adjusted model" : "every factor"}.` : `Each crude estimate uses everyone with that factor recorded${withAdj ? "; the adjusted model uses people with complete data for all its variables" : ""}.`}`;
  return { title, methodsText, used: N, total: nRows(d) };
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
