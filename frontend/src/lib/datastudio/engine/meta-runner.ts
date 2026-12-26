// Meta-analysis runner: one row per study. Same contract as run.ts and run-more.ts. Effect sizes and pooling are in ./meta.ts, checked
// against metafor in meta.test.ts.

import { colIndex, nRows, type Dataset } from "../types";
import { AnalysisError, completeRows, excludedNote, fmt, fmtP, type ForestRow, type TableCell } from "./common";
import { binaryEffect, continuousEffect, eggerTest, harmonicMean, invFreemanTukey, invLogit, leaveOneOut, metaAnalysis, proportionEffect, subgroupAnalysis, type Effect, type MetaFit, type Measure, type Model } from "./meta";
import { s, type Ctx, type Out } from "./kit";
import { zCrit } from "@/lib/stats/dist";

const NEEDS: Record<string, { keys: string[]; measures: Measure[] }> = {
  binary: { keys: ["e1", "n1", "e2", "n2"], measures: ["OR", "RR", "RD"] },
  continuous: { keys: ["m1", "sd1", "n1", "m2", "sd2", "n2"], measures: ["MD", "SMD"] },
  generic: { keys: ["yi", "se"], measures: ["GEN"] },
  proportion: { keys: ["cases", "total"], measures: ["PLO", "PFT"] },
};
const FIELD_LABEL: Record<string, string> = {
  e1: "events in group 1", n1: "size of group 1", e2: "events in group 2", n2: "size of group 2", m1: "mean in group 1", sd1: "SD in group 1",
  m2: "mean in group 2", sd2: "SD in group 2", yi: "effect estimate", se: "standard error", cases: "cases", total: "total examined",
};
const MEASURE_NAME: Record<Measure, string> = { OR: "odds ratio", RR: "risk ratio", RD: "risk difference", MD: "mean difference", SMD: "standardised mean difference (Hedges' g)", GEN: "effect", PLO: "proportion", PFT: "proportion" };
/** "p = 0.03" or "p < 0.001". */
const pIs = (p: number) => { const t = fmtP(p); return /^[<>]/.test(t) ? `p ${t.replace(/^([<>])/, "$1 ")}` : `p = ${t}`; };
const SHORT: Record<Measure, string> = { OR: "OR", RR: "RR", RD: "RD", MD: "MD", SMD: "SMD", GEN: "Effect", PLO: "Proportion", PFT: "Proportion" };
const MODEL_NAME: Record<Model, string> = { EE: "common-effect (equal-effects) model", DL: "random-effects model (DerSimonian-Laird)", REML: "random-effects model (restricted maximum likelihood)" };

export function runMeta(c: Ctx): Out {
  const { d, p, conf } = c;
  const input = String(p.input ?? "binary");
  const spec = NEEDS[input];
  if (!spec) throw new AnalysisError("Choose the kind of study data: event counts, means and SDs, effect estimates with standard errors, or cases out of a total.");
  const isProp = input === "proportion";
  // A proportion has its own two transformations, so another measure left over from an earlier choice falls back to the logit.
  const asked = String(p.measure ?? spec.measures[0]);
  const measure = (input === "generic" ? "GEN" : isProp && !spec.measures.includes(asked as Measure) ? "PLO" : asked) as Measure;
  if (!spec.measures.includes(measure)) throw new AnalysisError(`With ${input === "binary" ? "event counts" : "means and SDs"}, choose ${spec.measures.join(", ")} as the effect measure.`);
  const model = String(p.model ?? "REML") as Model;
  if (!["EE", "DL", "REML"].includes(model)) throw new AnalysisError("Choose a model.");
  const logScale = input === "generic" ? p.logScale === true : measure === "OR" || measure === "RR";

  const names = spec.keys.map((k) => { const v = p[k] as string | undefined; if (!v) throw new AnalysisError(`Choose the variable holding the ${FIELD_LABEL[k]}.`); return v; });
  const studyVar = s(p.study);
  const subVar = (p.subgroup as string | undefined) || null;
  const onlyVar = (p.onlyVar as string | undefined) || null;
  const onlyLevel = onlyVar ? String(p.onlyLevel ?? "") : "";
  if (onlyVar && !onlyLevel) throw new AnalysisError("Choose which value of the variable to analyse, or clear the variable.");
  const hk = p.hk === true && model !== "EE";
  const used = [studyVar, ...names, ...(subVar ? [subVar] : [])];
  // One outcome (or any other subset) at a time: an extraction with several outcomes has a row per study and outcome.
  const oj = onlyVar ? colIndex(d, onlyVar) : -1;
  const rows = completeRows(d, used, onlyVar ? (i) => String(d.columns[oj][i] ?? "") === onlyLevel : undefined);
  if (rows.length < 2) throw new AnalysisError("A meta-analysis needs at least two studies with complete data.");
  if (rows.length > 500) throw new AnalysisError("At most 500 studies are supported.");
  const col = (k: string) => d.columns[colIndex(d, p[k] as string)];
  const sj = colIndex(d, studyVar);
  const num = (k: string, i: number) => col(k)[i] as number;

  const effects: Effect[] = [];
  const studies: string[] = [];
  const sizes: number[] = [];
  const dataText: string[] = [];
  const subOf: string[] = [];
  const subj = subVar ? colIndex(d, subVar) : -1;
  for (const i of rows) {
    const label = String(d.columns[sj][i]);
    try {
      if (input === "binary") {
        const e1 = num("e1", i), n1 = num("n1", i), e2 = num("e2", i), n2 = num("n2", i);
        if (![e1, n1, e2, n2].every((x) => Number.isInteger(x) && x >= 0) || e1 > n1 || e2 > n2) throw new Error("events must be whole numbers no larger than the group size");
        effects.push(binaryEffect(measure as "OR" | "RR" | "RD", e1, n1 - e1, e2, n2 - e2));
        dataText.push(`${e1}/${n1} vs ${e2}/${n2}`);
      } else if (input === "continuous") {
        effects.push(continuousEffect(measure as "MD" | "SMD", num("m1", i), num("sd1", i), num("n1", i), num("m2", i), num("sd2", i), num("n2", i)));
        dataText.push(`${num("n1", i)} vs ${num("n2", i)}`);
      } else if (isProp) {
        const x = num("cases", i), n = num("total", i);
        effects.push(proportionEffect(measure as "PLO" | "PFT", x, n));
        sizes.push(n);
        dataText.push(`${x}/${n}`);
      } else {
        const se = num("se", i);
        if (!(se > 0)) throw new Error("the standard error must be above zero");
        effects.push({ yi: num("yi", i), vi: se * se });
      }
    } catch (e) {
      throw new AnalysisError(`Study "${label}": ${(e as Error).message}.`);
    }
    studies.push(label);
    if (subVar) subOf.push(String(d.columns[subj][i]));
  }

  let fit: MetaFit;
  try { fit = metaAnalysis(effects, model, conf, { hk }); } catch (e) { throw new AnalysisError((e as Error).message); }
  // Each study's own interval always uses the normal distribution, as metafor's forest() shows it.
  const zc = zCrit(conf);
  // A Freeman-Tukey value is turned back into a proportion with the study's own size, or for a pooled value the harmonic mean of the sizes.
  const nHm = isProp ? harmonicMean(sizes) : 0;
  const back = (x: number, n = nHm) => (isProp ? (measure === "PFT" ? invFreemanTukey(x, n) : invLogit(x)) : logScale ? Math.exp(x) : x);
  const cl = `${Math.round(conf * 100)}%`;
  const what = MEASURE_NAME[measure];

  const dp = isProp || measure === "RD" ? 3 : 2;
  const ciText = (est: number, lo: number, hi: number) => `${fmt(est, dp)} [${fmt(lo, dp)}, ${fmt(hi, dp)}]`;
  const statName = hk ? "t" : "z";

  // Subgroups: each pooled on its own, then the test for differences between them.
  const subNames = subVar ? [...new Set(subOf)] : [];
  let sub: ReturnType<typeof subgroupAnalysis> | null = null;
  if (subVar) {
    if (subNames.length < 2) c.warnings.push({ level: "warning", text: `Every study is in the same ${subVar} subgroup, so no subgroup analysis was done.` });
    else if (subNames.length > 20) throw new AnalysisError("At most 20 subgroups are supported.");
    else {
      try { sub = subgroupAnalysis(subNames.map((g) => ({ name: g, effects: effects.filter((_, k) => subOf[k] === g) })), model, conf, { hk }); }
      catch (e) { throw new AnalysisError((e as Error).message); }
    }
  }

  c.tables.push({
    title: "Studies", columns: ["Study", ...(sub ? ["Subgroup"] : []), logScale ? `${what} (exp)` : what, `${cl} CI lower`, `${cl} CI upper`, "Weight (%)"],
    rows: effects.map((e, k): TableCell[] => { const h = zc * Math.sqrt(e.vi); return [studies[k], ...(sub ? [subOf[k]] : []), back(e.yi, sizes[k]), back(e.yi - h, sizes[k]), back(e.yi + h, sizes[k]), fit.weights[k]]; }),
    kinds: ["text", ...(sub ? (["text"] as const) : []), "num", "num", "num", "num"],
    notes: input === "binary" && measure !== "RD" ? ["Tables with a zero cell have 0.5 added to every cell before the log odds or risk ratio is computed."]
      : isProp && measure === "PLO" ? ["Studies with no cases, or with every participant a case, have 0.5 added to cases and non-cases before the logit is computed."] : undefined,
  });
  c.tables.push({
    title: `Pooled estimate: ${MODEL_NAME[model]}${hk ? " with the Hartung-Knapp adjustment" : ""}`,
    // A test that a proportion is 0.5 (logit 0) answers no question a prevalence review asks, so proportions show no z and p.
    columns: ["Studies", `Pooled ${what}`, `${cl} CI lower`, `${cl} CI upper`, ...(isProp ? [] : [statName, "p"]), ...(model === "EE" ? [] : ["Prediction interval lower", "Prediction interval upper"])],
    rows: [[fit.k, back(fit.est), back(fit.ciLo), back(fit.ciHi), ...(isProp ? [] : [fit.z, fit.p]), ...(model === "EE" ? [] : [back(fit.piLo!), back(fit.piHi!)])]],
    kinds: ["int", "num", "num", "num", ...(isProp ? [] : (["num", "p"] as const)), ...(model === "EE" ? [] : (["num", "num"] as const))],
    notes: [
      ...(logScale ? ["Pooling is on the log scale; estimates are shown exponentiated."]
        : isProp ? [measure === "PFT" ? `Pooling is on the Freeman-Tukey double arcsine scale; proportions are back-transformed by Miller's inversion, the pooled ones with the harmonic mean of the study sizes (${fmt(nHm, 1)}).` : "Pooling is on the logit scale; proportions are back-transformed."] : []),
      ...(hk ? [`The interval${isProp ? "" : ", test"} and prediction interval use the t distribution with ${fit.df} degrees of freedom (Hartung-Knapp).`] : []),
    ],
  });
  c.tables.push({
    title: "Heterogeneity", columns: ["Q", "df", "p (Q)", "tau²", "I² (%)", "H²"],
    rows: [[fit.Q, fit.df, fit.Qp, fit.tau2, fit.I2, fit.H2]], kinds: ["num", "int", "p", "num", "num", "num"],
  });

  if (sub) {
    c.tables.push({
      title: `Subgroups by ${subVar}`, columns: ["Subgroup", "Studies", `Pooled ${what}`, `${cl} CI lower`, `${cl} CI upper`, "tau²", "I² (%)"],
      rows: sub.groups.map((g): TableCell[] => {
        const n = effects.filter((_, k) => subOf[k] === g.name).length;
        if (g.fit) return [g.name, n, back(g.fit.est), back(g.fit.ciLo), back(g.fit.ciHi), g.fit.tau2, g.fit.I2];
        const e = g.single!, h = zc * Math.sqrt(e.vi), size = sizes[subOf.indexOf(g.name)];
        return [g.name, n, back(e.yi, size), back(e.yi - h, size), back(e.yi + h, size), null, null];
      }),
      kinds: ["text", "int", "num", "num", "num", "num", "num"],
      notes: [`Each subgroup is pooled on its own, with its own tau². Test for subgroup differences: Q = ${fmt(sub.Q, 2)}, df = ${sub.df}, ${pIs(sub.p)}, I² = ${fmt(sub.I2, 1)}%. Subgroup comparisons are observational and should be planned in the protocol.`],
    });
  }

  if (p.loo === true) {
    if (fit.k < 3) c.warnings.push({ level: "note", text: "Leaving one study out needs at least three studies." });
    else {
      const l = leaveOneOut(effects, model, conf, { hk });
      c.tables.push({
        title: "Sensitivity analysis: each study left out in turn",
        columns: ["Study left out", `Pooled ${what}`, `${cl} CI lower`, `${cl} CI upper`, ...(isProp ? [] : ["p"]), "tau²", "I² (%)"],
        rows: l.map((f, k): TableCell[] => [studies[k], back(f.est), back(f.ciLo), back(f.ciHi), ...(isProp ? [] : [f.p]), f.tau2, f.I2]),
        kinds: ["text", "num", "num", "num", ...(isProp ? [] : (["p"] as const)), "num", "num"],
        notes: isProp && measure === "PFT" ? ["Pooled proportions are back-transformed with the harmonic mean of all the study sizes."] : undefined,
      });
      Object.assign(c.key, { loo_min: back(Math.min(...l.map((f) => f.est))), loo_max: back(Math.max(...l.map((f) => f.est))) });
    }
  }

  // Funnel plot and Egger's test only from 10 studies (Cochrane Handbook 13.3.5.4): with fewer the test has too little power.
  let egger: ReturnType<typeof eggerTest> | null = null;
  if (fit.k >= 10) {
    try { egger = eggerTest(effects); } catch { egger = null; }
    if (egger) {
      c.tables.push({
        title: "Egger's test for funnel plot asymmetry", columns: ["t", "df", "p"], rows: [[egger.t, egger.df, egger.p]], kinds: ["num", "int", "p"],
        notes: ["Weighted regression of the effects on their standard errors. A small p suggests small-study effects, which publication bias, poorer methods in small studies or true heterogeneity can each cause."],
      });
      Object.assign(c.key, { egger_t: egger.t, egger_p: egger.p });
    }
  } else c.warnings.push({ level: "note", text: "With fewer than 10 studies, a funnel plot and Egger's test have too little power to detect small-study effects, so they are not shown." });

  // Forest plot laid out for publication: data, weights, the effect as text, diamonds for pooled results and the prediction interval.
  const studyRow = (k: number, weight: number): ForestRow => {
    const e = effects[k], h = zc * Math.sqrt(e.vi), est = back(e.yi, sizes[k]), lo = back(e.yi - h, sizes[k]), hi = back(e.yi + h, sizes[k]);
    return { label: studies[k], est, lo, hi, kind: "study", weight, data: dataText[k], text: ciText(est, lo, hi) };
  };
  const pooledRows = (f: MetaFit, label: string): ForestRow[] => [
    { label, est: back(f.est), lo: back(f.ciLo), hi: back(f.ciHi), kind: "pooled", weight: 100, text: ciText(back(f.est), back(f.ciLo), back(f.ciHi)) },
    ...(f.model === "EE" || f.piLo === null ? [] : [{ label: "Prediction interval", est: back(f.est), lo: back(f.piLo), hi: back(f.piHi!), kind: "pi" as const, text: `[${fmt(back(f.piLo), dp)}, ${fmt(back(f.piHi!), dp)}]` }]),
  ];
  const het = (f: MetaFit) => `${f.model === "EE" ? "" : `tau² = ${fmt(f.tau2, 3)}; `}Q = ${fmt(f.Q, 2)}, df = ${f.df} (${pIs(f.Qp)}); I² = ${fmt(f.I2, 0)}%`;
  const forestRows: ForestRow[] = [];
  const notes: string[] = [];
  const short = model === "EE" ? "common effect" : "random effects";
  if (sub) {
    for (const g of sub.groups) {
      const ks = effects.map((_, k) => k).filter((k) => subOf[k] === g.name);
      forestRows.push({ label: g.name, est: NaN, lo: NaN, hi: NaN, kind: "heading" });
      if (g.fit) {
        ks.forEach((k, j) => forestRows.push(studyRow(k, g.fit!.weights[j])));
        forestRows.push({ ...pooledRows(g.fit, `Subtotal (${short})`)[0] });
        notes.push(`${g.name}: ${het(g.fit)}`);
      } else ks.forEach((k) => forestRows.push(studyRow(k, 100)));
    }
    forestRows.push({ label: "All studies", est: NaN, lo: NaN, hi: NaN, kind: "heading" });
  } else effects.forEach((_, k) => forestRows.push(studyRow(k, fit.weights[k])));
  forestRows.push(...pooledRows(fit, `Total (${short})`));
  notes.push(`Heterogeneity: ${het(fit)}`);
  if (!isProp) notes.push(`Test for overall effect: ${statName} = ${fmt(fit.z, 2)} (${pIs(fit.p)})${hk ? `, Hartung-Knapp` : ""}`);
  if (sub) notes.push(`Test for subgroup differences: Q = ${fmt(sub.Q, 2)}, df = ${sub.df} (${pIs(sub.p)}); weights are within each subgroup`);
  c.charts.push({
    // For proportions the line marks the pooled proportion, as prevalence forest plots usually show.
    kind: "forest", title: `Forest plot (${what})`, log: logScale, ref: isProp ? back(fit.est) : logScale ? 1 : 0, xLabel: what.charAt(0).toUpperCase() + what.slice(1),
    rows: forestRows, notes, effectLabel: `${SHORT[measure]} [${cl} CI]`,
    dataLabel: input === "binary" ? "Events" : input === "continuous" ? "N" : isProp ? "Cases/N" : undefined,
  });
  if (egger) {
    // The funnel shows each study on the scale it was pooled on (ratios on a log axis).
    const scale = isProp ? (measure === "PFT" ? "Freeman-Tukey transformed proportion" : "Logit proportion") : what;
    c.charts.push({
      kind: "funnel", title: `Funnel plot (Egger's test p = ${fmtP(egger.p)})`, log: logScale, xLabel: scale,
      center: logScale ? Math.exp(fit.est) : fit.est, points: effects.map((e, k) => ({ x: logScale ? Math.exp(e.yi) : e.yi, se: Math.sqrt(e.vi), label: studies[k] })),
    });
  }
  if (sub) Object.assign(c.key, { subgroup_Q: sub.Q, subgroup_df: sub.df, subgroup_p: sub.p });
  if (onlyVar) Object.assign(c.key, { analysed_subset: `${onlyVar} = ${onlyLevel}` });

  Object.assign(c.key, { k: fit.k, estimate: back(fit.est), ci_lower: back(fit.ciLo), ci_upper: back(fit.ciHi), ...(isProp ? {} : { p: fit.p }), tau2: fit.tau2, I2: fit.I2, Q: fit.Q, Q_p: fit.Qp });
  if (model !== "EE") Object.assign(c.key, { pi_lower: back(fit.piLo!), pi_upper: back(fit.piHi!) });

  c.assumptions.push({ name: "Independent studies", detail: "Each row is a separate study with its own participants. Several results from one study need a multilevel model, which this method does not fit.", status: "check" });
  if (model === "EE") c.assumptions.push({ name: "One true effect", detail: `A common-effect model assumes every study estimates the same effect. With I² = ${fmt(fit.I2, 1)}% and Q p = ${fmtP(fit.Qp)}, ${fit.Qp < 0.1 || fit.I2 > 50 ? "that looks doubtful; consider a random-effects model" : "nothing argues strongly against it"}.`, status: fit.Qp < 0.1 || fit.I2 > 50 ? "violated" : "met" });
  else c.assumptions.push({ name: "Between-study variance", detail: `tau² = ${fmt(fit.tau2, 4)}. The prediction interval shows where the effect in a new, similar study is likely to fall.${fit.k < 5 ? " With fewer than five studies, tau² is estimated very imprecisely." : ""}`, status: fit.k < 5 ? "check" : "info" });
  const inSubset = onlyVar ? effectsTotal(d, oj, onlyLevel) : nRows(d);
  c.warnings.push(...excludedNote(inSubset, rows.length, used));
  // Rows for other outcomes are not missing data: they belong to another analysis.
  if (onlyVar && nRows(d) > inSubset) { const o = nRows(d) - inSubset; c.warnings.push({ level: "note", text: `${o} row${o === 1 ? "" : "s"} for other values of ${onlyVar} ${o === 1 ? "is" : "are"} not part of this analysis.` }); }
  if (hk && fit.k === 2) c.warnings.push({ level: "warning", text: "With two studies, the Hartung-Knapp interval uses the t distribution with one degree of freedom and is very wide." });
  const extra = [
    hk ? ` Confidence intervals${isProp ? "" : " and tests"} used the Hartung-Knapp adjustment, with the t distribution on k - 1 degrees of freedom.` : "",
    sub ? ` Subgroups defined by ${subVar} were pooled separately, each with its own between-study variance, and compared with a test for subgroup differences (Cochran's Q across subgroup estimates).` : "",
    p.loo === true && fit.k >= 3 ? " Sensitivity was examined by leaving out each study in turn." : "",
    egger ? " Small-study effects were assessed with a funnel plot and Egger's regression test." : "",
    onlyVar ? ` Only rows with ${onlyVar} = "${onlyLevel}" were analysed.` : "",
  ].join("");

  return {
    title: `Meta-analysis of ${fit.k} studies (${what})${onlyVar ? `: ${onlyLevel}` : ""}`,
    methodsText: isProp
      ? `Study proportions (cases out of the total examined) were ${measure === "PFT" ? "transformed with the Freeman-Tukey double arcsine" : "logit-transformed"} and pooled by inverse-variance weighting using a ${MODEL_NAME[model]}${model === "EE" ? "" : `, with between-study variance (tau²) estimated by ${model === "DL" ? "the DerSimonian-Laird method" : "restricted maximum likelihood"}`}. Heterogeneity was assessed with Cochran's Q and I². Pooled proportions were back-transformed${measure === "PFT" ? " with Miller's inversion" : ""}${model === "EE" ? "" : `, and a ${cl} prediction interval is reported`}. Computations follow the formulas of the metafor package for R.${extra}`
      : `Study-level ${what}s${logScale ? " (analysed on the log scale)" : ""} were pooled by inverse-variance weighting using a ${MODEL_NAME[model]}${model === "EE" ? "" : `, with between-study variance (tau²) estimated by ${model === "DL" ? "the DerSimonian-Laird method" : "restricted maximum likelihood"}`}. Heterogeneity was assessed with Cochran's Q and I². ${hk ? "" : `${cl} confidence intervals use the normal distribution`}${hk ? `A ${cl} confidence interval is reported` : ""}${model === "EE" ? "" : `, and a ${cl} prediction interval is reported`}. Computations follow the formulas of the metafor package for R.${extra}`,
    used: rows.length, total: inSubset,
  };
}

/** Rows in the analysed subset, so the excluded-rows note counts missing data within the chosen outcome only. */
function effectsTotal(d: Dataset, j: number, level: string): number {
  let n = 0;
  for (const v of d.columns[j]) if (String(v ?? "") === level) n++;
  return n;
}
