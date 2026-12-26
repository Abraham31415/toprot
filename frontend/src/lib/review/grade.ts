// GRADE certainty of evidence and the Summary of findings table (Cochrane Handbook chapter 14; GRADE Handbook). The reviewers make every
// judgement: this file only adds them up, as GRADE does (start high for randomised trials and low for observational studies, one level
// down per serious concern and two per very serious one, up for a large effect, a dose-response gradient or confounding that would
// reduce the effect), and works out absolute effects from a relative effect and an assumed comparator risk.

export type Level = "not_serious" | "serious" | "very_serious";
export type DomainId = "rob" | "inconsistency" | "indirectness" | "imprecision" | "publication";
export type UpgradeId = "large" | "dose" | "confounding";
export type Certainty = "high" | "moderate" | "low" | "very_low";
export type Importance = "critical" | "important" | "limited";

export const DOMAINS: readonly { id: DomainId; label: string; guide: string }[] = [
  { id: "rob", label: "Risk of bias", guide: "Limitations in the studies' design or conduct, from the risk of bias assessments of the studies that contribute to this outcome." },
  { id: "inconsistency", label: "Inconsistency", guide: "Unexplained differences between study results: point estimates far apart, intervals that barely overlap, a large I² or a wide prediction interval." },
  { id: "indirectness", label: "Indirectness", guide: "Differences between the review question and the studies' populations, interventions, comparators or outcomes (for example a surrogate outcome)." },
  { id: "imprecision", label: "Imprecision", guide: "Few participants or events, or a confidence interval that includes both important benefit and no benefit or harm." },
  { id: "publication", label: "Publication bias", guide: "Studies likely to be missing: funnel plot asymmetry (from 10 studies), only small industry-funded trials, or known unpublished studies." },
];
export const UPGRADES: readonly { id: UpgradeId; label: string; max: 1 | 2 }[] = [
  { id: "large", label: "Large effect (relative risk above 2 or below 0.5; above 5 or below 0.2 for two levels)", max: 2 },
  { id: "dose", label: "Dose-response gradient", max: 1 },
  { id: "confounding", label: "All plausible confounding would reduce the effect, or suggest one when none was seen", max: 1 },
];
export const LEVEL_LABEL: Record<Level, string> = { not_serious: "Not serious", serious: "Serious (down one)", very_serious: "Very serious (down two)" };
export const CERTAINTY_LABEL: Record<Certainty, string> = { high: "High", moderate: "Moderate", low: "Low", very_low: "Very low" };
export const CERTAINTY_SYMBOL: Record<Certainty, string> = { high: "⊕⊕⊕⊕", moderate: "⊕⊕⊕◯", low: "⊕⊕◯◯", very_low: "⊕◯◯◯" };
export const IMPORTANCE_LABEL: Record<Importance, string> = { critical: "Critical", important: "Important", limited: "Of limited importance" };

export type DomainJudgement = { level: Level; reason: string };
export type GradeOutcome = {
  id: string; name: string; importance: Importance;
  /** "high" for randomised trials, "low" for observational studies. */
  start: "high" | "low";
  domains: Partial<Record<DomainId, DomainJudgement>>;
  upgrades: Partial<Record<UpgradeId, number>>;
  analysisId: string | null;
  /** Comparator risk per 1000 for the absolute effect of a ratio. */
  assumedRisk: number | null;
  participants: number | null; studies: number | null;
  /** Typed in when no saved analysis gives the effect (or to describe it in words, as for a narrative synthesis). */
  effectNote: string;
  comments: string;
};

const MAX_REASON = 1000;
const LEVELS: readonly Level[] = ["not_serious", "serious", "very_serious"];

/** The judgements as stored: unknown keys and values dropped, reasons trimmed. */
export function cleanDomains(raw: unknown): Partial<Record<DomainId, DomainJudgement>> {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Partial<Record<DomainId, DomainJudgement>> = {};
  for (const d of DOMAINS) {
    const v = o[d.id] as { level?: unknown; reason?: unknown } | undefined;
    if (!v || !LEVELS.includes(v.level as Level)) continue;
    out[d.id] = { level: v.level as Level, reason: typeof v.reason === "string" ? v.reason.trim().slice(0, MAX_REASON) : "" };
  }
  return out;
}
export function cleanUpgrades(raw: unknown): Partial<Record<UpgradeId, number>> {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Partial<Record<UpgradeId, number>> = {};
  for (const u of UPGRADES) { const n = Number(o[u.id]); if (Number.isInteger(n) && n >= 1 && n <= u.max) out[u.id] = n; }
  return out;
}

/** Certainty from the starting level, the downgrades and (for observational evidence only) the upgrades. */
export function certaintyOf(o: Pick<GradeOutcome, "start" | "domains" | "upgrades">): { certainty: Certainty; down: number; up: number; complete: boolean } {
  const down = DOMAINS.reduce((s, d) => s + (o.domains[d.id]?.level === "serious" ? 1 : o.domains[d.id]?.level === "very_serious" ? 2 : 0), 0);
  // GRADE upgrades observational evidence only, and only when nothing has been downgraded.
  const up = o.start === "low" && down === 0 ? Math.min(2, UPGRADES.reduce((s, u) => s + (o.upgrades[u.id] ?? 0), 0)) : 0;
  const score = Math.max(1, Math.min(4, (o.start === "high" ? 4 : 2) - down + up));
  return { certainty: (["very_low", "low", "moderate", "high"] as const)[score - 1], down, up, complete: DOMAINS.every((d) => !!o.domains[d.id]) };
}

/** What the reviewers say about each concern, for the table's footnotes: "Risk of bias: down one. Most weight from trials at high risk." */
export function gradeReasons(o: Pick<GradeOutcome, "start" | "domains" | "upgrades">): string[] {
  const out: string[] = [];
  for (const d of DOMAINS) {
    const j = o.domains[d.id];
    if (j && j.level !== "not_serious") out.push(`${d.label}: down ${j.level === "serious" ? "one" : "two"} level${j.level === "serious" ? "" : "s"}${j.reason ? `. ${j.reason}` : ""}`);
  }
  const { up } = certaintyOf(o);
  if (up) for (const u of UPGRADES) { const n = o.upgrades[u.id]; if (n) out.push(`${u.label.replace(/ \(.*$/, "")}: up ${n === 1 ? "one" : "two"} level${n === 1 ? "" : "s"}`); }
  return out;
}

/**
 * Risk with the intervention per 1000 from a comparator risk per 1000 and a risk ratio or odds ratio (and its interval), as the Cochrane
 * Handbook 14.1.5.1 gives: for an OR, risk = OR x ACR / (1 - ACR + OR x ACR).
 */
export function correspondingRisk(measure: "RR" | "OR", ratio: number, assumedPer1000: number): number {
  const acr = assumedPer1000 / 1000;
  const r = measure === "RR" ? ratio * acr : (ratio * acr) / (1 - acr + ratio * acr);
  return Math.min(1000, Math.max(0, r * 1000));
}

/** What a saved meta-analysis says about an outcome, from its stored key results and settings. */
export type AnalysisFacts = {
  title: string; measure: string; k: number | null; estimate: number | null; lo: number | null; hi: number | null;
  I2: number | null; piLo: number | null; piHi: number | null; eggerP: number | null; ratio: boolean;
};
export function analysisFacts(row: { title: string; config: unknown; result: unknown }): AnalysisFacts {
  const cfg = (row.config ?? {}) as Record<string, unknown>, key = ((row.result as { keyResults?: Record<string, unknown> } | null)?.keyResults ?? {});
  const num = (k: string) => (typeof key[k] === "number" && Number.isFinite(key[k] as number) ? (key[k] as number) : null);
  const input = String(cfg.input ?? "");
  const measure = input === "generic" ? (cfg.logScale === true ? "ratio" : "effect") : input === "proportion" ? "proportion" : String(cfg.measure ?? "");
  return {
    title: row.title, measure, k: num("k"), estimate: num("estimate"), lo: num("ci_lower"), hi: num("ci_upper"), I2: num("I2"),
    piLo: num("pi_lower"), piHi: num("pi_upper"), eggerP: num("egger_p"), ratio: measure === "OR" || measure === "RR" || measure === "ratio",
  };
}

/** Facts from the analysis that bear on each domain, shown beside the judgement (never made into one). */
export function domainHints(f: AnalysisFacts | null): Partial<Record<DomainId, string>> {
  if (!f || f.estimate === null) return {};
  const nullValue = f.ratio ? 1 : f.measure === "proportion" ? null : 0;
  const out: Partial<Record<DomainId, string>> = {};
  const parts: string[] = [];
  if (f.I2 !== null) parts.push(`I² = ${f.I2.toFixed(0)}%`);
  if (f.piLo !== null && f.piHi !== null) parts.push(`prediction interval ${fmt(f.piLo)} to ${fmt(f.piHi)}${nullValue !== null && f.piLo < nullValue && f.piHi > nullValue ? ", which includes no effect" : ""}`);
  if (parts.length) out.inconsistency = `From the analysis: ${parts.join("; ")}.`;
  if (f.lo !== null && f.hi !== null) out.imprecision = `From the analysis: ${f.k ?? "?"} studies; 95% CI ${fmt(f.lo)} to ${fmt(f.hi)}${nullValue !== null && f.lo < nullValue && f.hi > nullValue ? ", which includes no effect" : ""}.`;
  out.publication = f.eggerP !== null ? `From the analysis: Egger's test p = ${f.eggerP < 0.001 ? "<0.001" : f.eggerP.toFixed(3)}.` : (f.k ?? 0) < 10 ? "From the analysis: fewer than 10 studies, too few for a funnel plot test." : "";
  if (!out.publication) delete out.publication;
  return out;
}
const fmt = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));

export type SofRow = (string | number | null)[];
/** The Summary of findings table, one row per outcome, critical outcomes first, as Cochrane reviews present it. */
export function sofTable(outcomes: GradeOutcome[], facts: Record<string, AnalysisFacts>): { title: string; columns: string[]; rows: SofRow[]; notes: string[] } {
  const order: Record<Importance, number> = { critical: 0, important: 1, limited: 2 };
  const notes: string[] = [];
  const rows = [...outcomes].sort((a, b) => order[a.importance] - order[b.importance]).map((o) => {
    const f = o.analysisId ? facts[o.analysisId] ?? null : null;
    const rel = f && f.estimate !== null && f.lo !== null && f.hi !== null ? `${f.measure === "ratio" ? "Ratio" : f.measure === "proportion" ? "Proportion" : f.measure} ${fmt(f.estimate)} (${fmt(f.lo)} to ${fmt(f.hi)})` : "";
    let comparator = "", intervention = "";
    if (f && (f.measure === "RR" || f.measure === "OR") && o.assumedRisk !== null && f.estimate !== null && f.lo !== null && f.hi !== null) {
      const m = f.measure as "RR" | "OR";
      comparator = `${Math.round(o.assumedRisk)} per 1000`;
      intervention = `${Math.round(correspondingRisk(m, f.estimate, o.assumedRisk))} per 1000 (${Math.round(correspondingRisk(m, f.lo, o.assumedRisk))} to ${Math.round(correspondingRisk(m, f.hi, o.assumedRisk))})`;
    }
    const studies = o.studies ?? f?.k ?? null;
    const who = [o.participants !== null ? `${o.participants.toLocaleString("en-GB")}` : "", studies !== null ? `(${studies} ${studies === 1 ? "study" : "studies"})` : ""].filter(Boolean).join(" ");
    const c = certaintyOf(o);
    const reasons = gradeReasons(o);
    let mark = "";
    if (reasons.length) { notes.push(...reasons.map((r, i) => `${notes.length + i + 1}. ${o.name}: ${r}`)); mark = ` (notes ${notes.length - reasons.length + 1}${reasons.length > 1 ? `-${notes.length}` : ""})`; }
    return [o.name, rel || o.effectNote, comparator, intervention, who, c.complete ? `${CERTAINTY_SYMBOL[c.certainty]} ${CERTAINTY_LABEL[c.certainty]}${mark}` : "Not yet rated", [o.effectNote && rel ? o.effectNote : "", o.comments].filter(Boolean).join(" ")];
  });
  return {
    title: "Summary of findings", columns: ["Outcome", "Relative effect (95% CI)", "Risk with comparator", "Risk with intervention (95% CI)", "Participants (studies)", "Certainty of the evidence (GRADE)", "Comments"],
    rows, notes: [...notes, "GRADE: high, further research is very unlikely to change confidence in the estimate; moderate, likely to have an important impact and may change it; low, very likely to have an important impact and is likely to change it; very low, any estimate is very uncertain."],
  };
}
