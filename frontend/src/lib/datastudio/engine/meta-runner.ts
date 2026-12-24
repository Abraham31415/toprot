// Meta-analysis runner: one row per study. Same contract as run.ts and run-more.ts. Effect sizes and pooling are in ./meta.ts, checked
// against metafor in meta.test.ts.

import { colIndex, nRows } from "../types";
import { AnalysisError, completeRows, excludedNote, fmt, fmtP, type TableCell } from "./common";
import { binaryEffect, continuousEffect, harmonicMean, invFreemanTukey, invLogit, metaAnalysis, proportionEffect, type Effect, type Measure, type Model } from "./meta";
import { s, type Ctx, type Out } from "./kit";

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
  const used = [studyVar, ...names];
  const rows = completeRows(d, used);
  if (rows.length < 2) throw new AnalysisError("A meta-analysis needs at least two studies with complete data.");
  if (rows.length > 500) throw new AnalysisError("At most 500 studies are supported.");
  const col = (k: string) => d.columns[colIndex(d, p[k] as string)];
  const sj = colIndex(d, studyVar);
  const num = (k: string, i: number) => col(k)[i] as number;

  const effects: Effect[] = [];
  const studies: string[] = [];
  const sizes: number[] = [];
  for (const i of rows) {
    const label = String(d.columns[sj][i]);
    try {
      if (input === "binary") {
        const e1 = num("e1", i), n1 = num("n1", i), e2 = num("e2", i), n2 = num("n2", i);
        if (![e1, n1, e2, n2].every((x) => Number.isInteger(x) && x >= 0) || e1 > n1 || e2 > n2) throw new Error("events must be whole numbers no larger than the group size");
        effects.push(binaryEffect(measure as "OR" | "RR" | "RD", e1, n1 - e1, e2, n2 - e2));
      } else if (input === "continuous") {
        effects.push(continuousEffect(measure as "MD" | "SMD", num("m1", i), num("sd1", i), num("n1", i), num("m2", i), num("sd2", i), num("n2", i)));
      } else if (isProp) {
        const x = num("cases", i), n = num("total", i);
        effects.push(proportionEffect(measure as "PLO" | "PFT", x, n));
        sizes.push(n);
      } else {
        const se = num("se", i);
        if (!(se > 0)) throw new Error("the standard error must be above zero");
        effects.push({ yi: num("yi", i), vi: se * se });
      }
    } catch (e) {
      throw new AnalysisError(`Study "${label}": ${(e as Error).message}.`);
    }
    studies.push(label);
  }

  let fit;
  try { fit = metaAnalysis(effects, model, conf); } catch (e) { throw new AnalysisError((e as Error).message); }
  const zc = (fit.ciHi - fit.est) / fit.se;
  // A Freeman-Tukey value is turned back into a proportion with the study's own size, or for a pooled value the harmonic mean of the sizes.
  const nHm = isProp ? harmonicMean(sizes) : 0;
  const back = (x: number, n = nHm) => (isProp ? (measure === "PFT" ? invFreemanTukey(x, n) : invLogit(x)) : logScale ? Math.exp(x) : x);
  const cl = `${Math.round(conf * 100)}%`;
  const what = MEASURE_NAME[measure];

  c.tables.push({
    title: "Studies", columns: ["Study", logScale ? `${what} (exp)` : what, `${cl} CI lower`, `${cl} CI upper`, "Weight (%)"],
    rows: effects.map((e, k): TableCell[] => { const h = zc * Math.sqrt(e.vi); return [studies[k], back(e.yi, sizes[k]), back(e.yi - h, sizes[k]), back(e.yi + h, sizes[k]), fit.weights[k]]; }),
    kinds: ["text", "num", "num", "num", "num"],
    notes: input === "binary" && measure !== "RD" ? ["Tables with a zero cell have 0.5 added to every cell before the log odds or risk ratio is computed."]
      : isProp && measure === "PLO" ? ["Studies with no cases, or with every participant a case, have 0.5 added to cases and non-cases before the logit is computed."] : undefined,
  });
  c.tables.push({
    title: `Pooled estimate: ${MODEL_NAME[model]}`,
    // A test that a proportion is 0.5 (logit 0) answers no question a prevalence review asks, so proportions show no z and p.
    columns: ["Studies", `Pooled ${what}`, `${cl} CI lower`, `${cl} CI upper`, ...(isProp ? [] : ["z", "p"]), ...(model === "EE" ? [] : ["Prediction interval lower", "Prediction interval upper"])],
    rows: [[fit.k, back(fit.est), back(fit.ciLo), back(fit.ciHi), ...(isProp ? [] : [fit.z, fit.p]), ...(model === "EE" ? [] : [back(fit.piLo!), back(fit.piHi!)])]],
    kinds: ["int", "num", "num", "num", ...(isProp ? [] : (["num", "p"] as const)), ...(model === "EE" ? [] : (["num", "num"] as const))],
    notes: logScale ? ["Pooling is on the log scale; estimates are shown exponentiated."]
      : isProp ? [measure === "PFT" ? `Pooling is on the Freeman-Tukey double arcsine scale; proportions are back-transformed by Miller's inversion, the pooled ones with the harmonic mean of the study sizes (${fmt(nHm, 1)}).` : "Pooling is on the logit scale; proportions are back-transformed."] : undefined,
  });
  c.tables.push({
    title: "Heterogeneity", columns: ["Q", "df", "p (Q)", "tau²", "I² (%)", "H²"],
    rows: [[fit.Q, fit.df, fit.Qp, fit.tau2, fit.I2, fit.H2]], kinds: ["num", "int", "p", "num", "num", "num"],
  });
  c.charts.push({
    // For proportions the line marks the pooled proportion, as prevalence forest plots usually show.
    kind: "forest", title: `Forest plot (${what})`, log: logScale, ref: isProp ? back(fit.est) : logScale ? 1 : 0, xLabel: what,
    rows: [...effects.map((e, k) => { const h = zc * Math.sqrt(e.vi); return { label: studies[k], est: back(e.yi, sizes[k]), lo: back(e.yi - h, sizes[k]), hi: back(e.yi + h, sizes[k]) }; }), { label: `Pooled (${model})`, est: back(fit.est), lo: back(fit.ciLo), hi: back(fit.ciHi) }],
  });

  Object.assign(c.key, { k: fit.k, estimate: back(fit.est), ci_lower: back(fit.ciLo), ci_upper: back(fit.ciHi), ...(isProp ? {} : { p: fit.p }), tau2: fit.tau2, I2: fit.I2, Q: fit.Q, Q_p: fit.Qp });
  if (model !== "EE") Object.assign(c.key, { pi_lower: back(fit.piLo!), pi_upper: back(fit.piHi!) });

  c.assumptions.push({ name: "Independent studies", detail: "Each row is a separate study with its own participants. Several results from one study need a multilevel model, which this method does not fit.", status: "check" });
  if (model === "EE") c.assumptions.push({ name: "One true effect", detail: `A common-effect model assumes every study estimates the same effect. With I² = ${fmt(fit.I2, 1)}% and Q p = ${fmtP(fit.Qp)}, ${fit.Qp < 0.1 || fit.I2 > 50 ? "that looks doubtful; consider a random-effects model" : "nothing argues strongly against it"}.`, status: fit.Qp < 0.1 || fit.I2 > 50 ? "violated" : "met" });
  else c.assumptions.push({ name: "Between-study variance", detail: `tau² = ${fmt(fit.tau2, 4)}. The prediction interval shows where the effect in a new, similar study is likely to fall.${fit.k < 5 ? " With fewer than five studies, tau² is estimated very imprecisely." : ""}`, status: fit.k < 5 ? "check" : "info" });
  if (fit.k < 10) c.warnings.push({ level: "note", text: "With fewer than 10 studies, tests for small-study effects (funnel plot asymmetry) have little power and are not shown." });
  c.warnings.push(...excludedNote(nRows(d), rows.length, used));

  return {
    title: `Meta-analysis of ${fit.k} studies (${what})`,
    methodsText: isProp
      ? `Study proportions (cases out of the total examined) were ${measure === "PFT" ? "transformed with the Freeman-Tukey double arcsine" : "logit-transformed"} and pooled by inverse-variance weighting using a ${MODEL_NAME[model]}${model === "EE" ? "" : `, with between-study variance (tau²) estimated by ${model === "DL" ? "the DerSimonian-Laird method" : "restricted maximum likelihood"}`}. Heterogeneity was assessed with Cochran's Q and I². Pooled proportions were back-transformed${measure === "PFT" ? " with Miller's inversion" : ""}${model === "EE" ? "" : `, and a ${cl} prediction interval is reported`}. Computations follow the formulas of the metafor package for R.`
      : `Study-level ${what}s${logScale ? " (analysed on the log scale)" : ""} were pooled by inverse-variance weighting using a ${MODEL_NAME[model]}${model === "EE" ? "" : `, with between-study variance (tau²) estimated by ${model === "DL" ? "the DerSimonian-Laird method" : "restricted maximum likelihood"}`}. Heterogeneity was assessed with Cochran's Q and I². ${cl} confidence intervals use the normal distribution${model === "EE" ? "" : `, and a ${cl} prediction interval is reported`}. Computations follow the formulas of the metafor package for R.`,
    used: rows.length, total: nRows(d),
  };
}
