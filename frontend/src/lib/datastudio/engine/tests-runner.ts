// Several diagnostic tests side by side against one reference standard: sensitivity, specificity, predictive values, accuracy and AUC,
// one row for each test, as a dissertation's accuracy table. Same contract as run.ts.

import { analyzeDiagnostic } from "@/lib/stats/epi";
import { zCrit } from "@/lib/stats/dist";
import { yesNoOf } from "../prepare/columns";
import { colIndex, isMissing, nRows } from "../types";
import { AnalysisError, completeRows, fmt, levelLabel, levels, type TableCell } from "./common";
import { defaultEvent } from "./factors";
import { s, type Ctx, type Out } from "./kit";
import { rocAuc } from "./regression";

const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function runCompareTests(c: Ctx): Out {
  const { d, p, conf } = c;
  const ref = s(p.reference), tests = p.tests as string[], chosen = (p.positives as Record<string, string>) ?? {}, lower = new Set((p.lowerIsPositive as string[]) ?? []);
  if (tests.includes(ref)) throw new AnalysisError("The reference standard cannot also be one of the tests.");
  const rj = colIndex(d, ref), rv = d.variables[rj], refLabel = rv.label?.trim() || ref;
  const withRef = completeRows(d, [ref]);
  const lr = levels(d, rj, withRef);
  if (lr.length !== 2) throw new AnalysisError(`${ref} must have exactly two values; it has ${lr.length}.`);
  const diseased = (p.diseased as string | undefined) ?? defaultEvent(rv, lr);
  p.diseased = diseased; // Recorded with the result, so a later run counts the same answer.
  const sameRows = p.rows === "same", base = sameRows ? completeRows(d, [ref, ...tests]) : withRef;
  const sick = (i: number) => String(d.columns[rj][i]) === diseased;
  const z = zCrit(conf), cl = `${Math.round(conf * 100)}% CI`, dp = Math.round((p.decimals as number) ?? 1);
  const pc = (x: number, ci: { lower: number; upper: number }) => (Number.isFinite(x) ? `${(100 * x).toFixed(dp)} (${(100 * ci.lower).toFixed(dp)} to ${(100 * ci.upper).toFixed(dp)})` : "-");
  const rat = (x: number, ci: { lower: number; upper: number }) => (Number.isFinite(x) ? `${fmt(x, 2)} (${fmt(ci.lower, 2)} to ${fmt(ci.upper, 2)})` : "-");

  const main: TableCell[][] = [], counts: TableCell[][] = [], why: string[] = [], numbers: string[] = [];
  let corrected = false;
  for (const name of tests) {
    const j = colIndex(d, name), v = d.variables[j], label = v.label?.trim() || name;
    const rows = base.filter((i) => !isMissing(v, d.columns[j][i]));
    const y = rows.map((i) => (sick(i) ? 1 : 0)), with_ = y.filter((x) => x).length;
    const lv = levels(d, j, rows);
    const skip = (reason: string) => { why.push(`${label}: ${reason}`); main.push([label, rows.length, "", "", "", "", "", "Not estimable"]); };
    if (!rows.length || !with_ || with_ === rows.length) { skip(!rows.length ? "no one has both this test and the reference standard recorded" : `everyone with this test recorded ${with_ ? "has" : "does not have"} the condition`); continue; }
    const auc = (score: number[]) => { const r = rocAuc(score, y); return `${fmt(r.auc, 2)} (${fmt(Math.max(0, r.auc - z * r.se), 2)} to ${fmt(Math.min(1, r.auc + z * r.se), 2)})`; };
    const measured = v.type === "numeric" && v.measure === "scale" && lv.length > 2;
    if (measured) {
      // A measurement has no sensitivity until a cut-off is chosen; its AUC covers every cut-off.
      numbers.push(label);
      const a = auc(rows.map((i) => (d.columns[j][i] as number) * (lower.has(name) ? -1 : 1)));
      main.push([`${label}${lower.has(name) ? " (lower is positive)" : ""}`, rows.length, "", "", "", "", "", a]);
      c.key[`auc_${name}`] = rocAuc(rows.map((i) => (d.columns[j][i] as number) * (lower.has(name) ? -1 : 1)), y).auc;
      continue;
    }
    const yn = yesNoOf(v, lv.map((value) => ({ value })));
    const pos = chosen[name] !== undefined && lv.includes(chosen[name]) ? chosen[name] : lv.length === 2 && yn?.yes.length === 1 && lv.includes(yn.yes[0]) ? yn.yes[0] : null;
    if (pos === null) { skip(lv.length < 2 ? "everyone has the same result" : "choose which answer counts as a positive result"); continue; }
    const t = { a: 0, b: 0, c: 0, d: 0 };
    for (const i of rows) { const plus = String(d.columns[j][i]) === pos; if (plus && sick(i)) t.a++; else if (plus) t.b++; else if (sick(i)) t.c++; else t.d++; }
    const r = analyzeDiagnostic(t, conf);
    corrected ||= r.corrected;
    main.push([label, rows.length, pc(r.sensitivity, r.sensitivityCi), pc(r.specificity, r.specificityCi), pc(r.ppv, r.ppvCi), pc(r.npv, r.npvCi), pc(r.accuracy, r.accuracyCi), auc(rows.map((i) => (String(d.columns[j][i]) === pos ? 1 : 0)))]);
    counts.push([label, levelLabel(v, pos), t.a, t.b, t.c, t.d, rat(r.lrPositive, r.lrPositiveCi), rat(r.lrNegative, r.lrNegativeCi)]);
    Object.assign(c.key, { [`sensitivity_${name}`]: r.sensitivity, [`specificity_${name}`]: r.specificity, [`ppv_${name}`]: r.ppv, [`npv_${name}`]: r.npv });
  }
  if (main.every((r) => r[7] === "Not estimable")) throw new AnalysisError(`No test could be compared with ${refLabel}: ${why.join("; ")}.`);
  const has = levelLabel(rv, diseased);
  const notes = [
    `Against ${refLabel} = ${has}. Percentages with Wilson ${cl}s; AUC with DeLong ${cl}s. For a yes/no test the AUC is the average of sensitivity and specificity.`,
    sameRows ? `Every test uses the same ${base.length.toLocaleString("en-GB")} people, with all tests and the reference standard recorded.` : "n is the number of people with both the test and the reference standard recorded.",
    "Predictive values depend on how common the condition is in this sample.",
    ...(numbers.length ? [`${names(numbers)} ${numbers.length === 1 ? "is a measurement, so it has" : "are measurements, so they have"} only an AUC here: make a yes/no column at a cut-off for the rest, or use ROC curve to find one.`] : []),
    ...(why.length ? [`Not estimable: ${why.join("; ")}.`] : []),
  ];
  c.tables.push({ title: `Accuracy of ${tests.length === 1 ? "the test" : `${tests.length} tests`} against ${refLabel}`, columns: ["Test", "n", `Sensitivity, % (${cl})`, `Specificity, % (${cl})`, `PPV, % (${cl})`, `NPV, % (${cl})`, `Accuracy, % (${cl})`, `AUC (${cl})`], kinds: ["text", "int", "text", "text", "text", "text", "text", "text"], rows: main, notes });
  if (counts.length) c.tables.push({ title: "Counts and likelihood ratios", columns: ["Test", "Positive result", "True positive", "False positive", "False negative", "True negative", `LR+ (${cl})`, `LR- (${cl})`], kinds: ["text", "text", "int", "int", "int", "int", "text", "text"], rows: counts, notes: corrected ? ["Where a count is zero, 0.5 was added to every cell for the likelihood ratios."] : [] });
  c.assumptions.push({ name: "Reference standard", detail: `${refLabel} is taken as correct for everyone.`, status: "check" });
  if (!sameRows && tests.length > 1) c.assumptions.push({ name: "Same people", detail: "Each test uses everyone with it recorded, so the rows can describe different people. Choose the same people to compare tests directly.", status: "check" });
  const used = sameRows ? base.length : withRef.length;
  return {
    title: `Accuracy of ${names(tests.map((t) => d.variables[colIndex(d, t)].label?.trim() || t))} against ${refLabel}`,
    methodsText: `The accuracy of ${names(tests.map((t) => d.variables[colIndex(d, t)].label?.trim() || t))} was assessed against ${refLabel} as the reference standard. Sensitivity, specificity, positive and negative predictive values and accuracy are given with Wilson ${cl}s, and the area under the ROC curve with DeLong ${cl}s.${sameRows ? " All tests were compared in the same participants." : " Each test was assessed in the participants with that test and the reference standard recorded."}`,
    used, total: nRows(d),
  };
}
