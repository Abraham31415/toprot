import { z } from "zod";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import { numbersFound } from "@/lib/evidence/fill";
import { locateQuote } from "@/lib/pdf/qa";
import { SIZE_METHODS, type SizeMethod } from "./objective-sample-size";

// Published figures for an objective's sample size calculation. The AI reads the titles and abstracts (and PDF passages) it is given and
// lists figures the chosen formula needs. A figure is kept only when its quote is in that paper's text, the number is in the quote, and it
// is a value the formula accepts. The researcher picks one; nothing is filled in here. Pure, so it can be tested.

type Kind = "proportion" | "number";
/** The inputs of each formula that come from earlier studies. The rest (margin of error, confidence, power, ratio) are the researcher's choice. */
const NEEDS: Record<string, { kind: Kind; ask: string }> = {
  "single_proportion.p": { kind: "proportion", ask: "the prevalence or proportion of the objective's main outcome in a population like the study's" },
  "single_mean.sd": { kind: "number", ask: "the standard deviation of the outcome, in its own units" },
  "two_proportions.p1": { kind: "proportion", ask: "the proportion with the outcome in the first group being compared" },
  "two_proportions.p2": { kind: "proportion", ask: "the proportion with the outcome in the second group being compared" },
  "two_means.delta": { kind: "number", ask: "the difference in means between the groups" },
  "two_means.sd": { kind: "number", ask: "the standard deviation of the outcome, in its own units" },
  "paired_means.delta": { kind: "number", ask: "the mean change within the same people" },
  "paired_means.sd": { kind: "number", ask: "the standard deviation of the change within the same people, not of the outcome itself" },
  "odds_ratio.p0": { kind: "proportion", ask: "the proportion exposed to the main factor among people WITHOUT the outcome" },
  "odds_ratio.or": { kind: "number", ask: "the odds ratio between the main factor and the outcome" },
  "cohort_rr.p0": { kind: "proportion", ask: "the risk of the outcome in people NOT exposed" },
  "cohort_rr.rr": { kind: "number", ask: "the relative risk or risk ratio of the outcome, not an odds ratio" },
  "correlation.r": { kind: "number", ask: "the correlation coefficient between the two variables" },
  "diagnostic.se": { kind: "proportion", ask: "the sensitivity of the test" },
  "diagnostic.sp": { kind: "proportion", ask: "the specificity of the test" },
  "diagnostic.prev": { kind: "proportion", ask: "the prevalence of the condition in people like those to be tested" },
  "survival.hr": { kind: "number", ask: "the hazard ratio between the groups" },
  "survival.pe": { kind: "proportion", ask: "the proportion who had the event during follow-up" },
};

export type NeededField = { id: string; label: string; kind: Kind; ask: string; min?: number; max?: number };
/** What a formula needs from earlier studies. Empty for no calculation. */
export function neededFields(method: SizeMethod | "none"): NeededField[] {
  return (SIZE_METHODS.find((m) => m.id === method)?.fields ?? []).flatMap((f) => {
    const n = NEEDS[`${method}.${f.id}`];
    return n ? [{ id: f.id, label: f.label, min: f.min, max: f.max, ...n }] : [];
  });
}

export const CAUTIONS = {
  selected_group: "Not a prevalence study",
  small_sample: "Fewer than 100 people",
  self_reported: "Self-reported",
  one_facility: "One hospital or clinic",
  different_population: "Different population",
  different_definition: "Different definition",
  subgroup: "A subgroup",
  adjusted: "Adjusted figure",
  pooled: "Pooled from several studies",
} as const;
export type Caution = keyof typeof CAUTIONS;

export type FigurePaper = {
  n: number; label: string; title: string; text: string; year: number | null; link: string | null; page?: number;
  /** The saved reference, or what saving a found paper needs. One of the two is always set, so a figure used can always be cited. */
  refId: string | null; record: { source: string; title: string; doi?: string; pmid?: string; openalexId?: string; epmcId?: string; s2Id?: string } | null;
};

export type Figure = {
  id: string; field: string;
  /** As the calculation takes it: 0.189 for 18.9%. */
  value: number;
  /** As the paper prints it. */
  shown: string; ci: string | null; n: number | null; place: string | null; population: string | null;
  cautions: Caution[]; quote: string; page?: number;
  label: string; title: string; year: number | null; link: string | null; refId: FigurePaper["refId"]; record: FigurePaper["record"];
};

export const FIGURES_SYSTEM = `You help a researcher find published figures for a sample size calculation. You are given one objective of their study, the inputs the formula needs, and numbered papers (title and abstract, or passages of the paper).

List the figures in these papers that could be used for those inputs, closest to the researcher's own population, setting and definition first.

Rules:
- Use ONLY the text given. Never give a figure from memory, and never work one out from others: the number must be printed in the paper.
- Each figure must measure what the input asks for. A figure for another outcome, another disease, or only a stage or subgroup of it is not the same thing: leave it out, or mark it "subgroup" if it is still useful.
- "value" is the number exactly as printed (18.9 for "18.9%"). "unit" is "percent" when it is printed as a percentage, otherwise "number".
- "quote" is copied exactly from that paper's text, at least a few words, and contains the number.
- Give the confidence interval, the number of participants and the place only if the text states them. Leave them null otherwise.
- "population" says in a few words who was studied and how the outcome was measured.
- For a prevalence or proportion, put studies that set out to measure it in everyone eligible first. A share reported in passing by a study of something else (a trial, a follow-up of high-risk patients, a test evaluation, only those who completed it) is usually too high: mark it "selected_group" and list it last.
- "cautions" lists what the researcher should weigh, as it applies: selected_group (as above), small_sample (fewer than 100 people), self_reported, one_facility (a single hospital or clinic), different_population, different_definition, subgroup, adjusted (standardised or adjusted figure), pooled (a review or meta-analysis).
- At most 10 figures, and at most 2 from one paper for the same input. If nothing fits, return an empty list. An empty list is better than a figure that does not fit.`;

export const FiguresSchema = z.object({
  figures: z.array(z.object({
    paper: z.number().int().describe("The number of the paper."),
    input: z.string().describe("The id of the input this figure is for, exactly as given."),
    value: z.number(),
    unit: z.enum(["percent", "number"]),
    ci_low: z.number().nullable(), ci_high: z.number().nullable(),
    participants: z.number().int().nullable(),
    place: z.string().nullable(),
    population: z.string().nullable(),
    cautions: z.array(z.enum(Object.keys(CAUTIONS) as [Caution, ...Caution[]])).max(Object.keys(CAUTIONS).length),
    quote: z.string(),
  })).max(20),
});
export type FiguresOutput = z.infer<typeof FiguresSchema>;

export type FigureQuestion = { objective: string; question?: string | null; title: string; design?: string };

export function buildFiguresUser(q: FigureQuestion, fields: NeededField[], papers: FigurePaper[]): string {
  const about = [`Study: ${q.title}`, q.design && `Design: ${q.design}`, `Objective: ${q.objective}`, q.question && `Research question: ${q.question}`].filter(Boolean).join("\n");
  const inputs = fields.map((f) => `- ${f.id}: ${f.label} (${f.ask})`).join("\n");
  return wrapUntrusted(`${about}\n\nInputs needed:\n${inputs}\n\nPapers:\n\n${papers.map((p) => `[Paper ${p.n}] ${p.label}${p.page ? `, PDF page ${p.page}` : ""}\nTitle: ${p.title}\nText: ${p.text}`).join("\n\n")}`);
}

/** A proportion from fewer people than this is too uncertain to plan on without a warning. */
const SMALL = 100;
const short = (s: string | null, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
const round = (x: number) => Math.round(x * 1e6) / 1e6;
const words = (s: string) => s.toLowerCase().match(/\p{L}{4,}/gu) ?? [];

/** Keeps the figures that can be confirmed in the papers, in the order given. Extras that cannot be confirmed are blanked, never the reason to keep one. */
export function verifyFigures(out: FiguresOutput, papers: FigurePaper[], fields: NeededField[]): { figures: Figure[]; dropped: number } {
  const figures: Figure[] = [], seen = new Set<string>();
  let dropped = 0;
  for (const f of out.figures) {
    const p = papers.find((x) => x.n === f.paper), field = fields.find((x) => x.id === f.input);
    const whole = p ? `${p.title}\n${p.text}` : "";
    const quote = p ? locateQuote(whole, f.quote) : null;
    const percent = f.unit === "percent";
    if (!p || !field || !quote || !numbersFound(String(Math.abs(f.value)), quote) || (percent && !/%|per ?cent/i.test(quote))) { dropped++; continue; }
    // A percentage is only for a proportion, and a proportion printed without a percent sign has to be one already.
    if (percent !== (field.kind === "proportion") && !(field.kind === "proportion" && f.value > 0 && f.value < 1)) { dropped++; continue; }
    const value = round(percent ? f.value / 100 : f.value);
    if (!Number.isFinite(value) || (field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) { dropped++; continue; }
    const source = p.refId ?? p.record?.doi ?? p.record?.pmid ?? p.title;
    const key = `${source}|${field.id}|${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hasCi = f.ci_low !== null && f.ci_high !== null && f.ci_low <= f.value && f.ci_high >= f.value && numbersFound(`${Math.abs(f.ci_low)} ${Math.abs(f.ci_high)}`, whole);
    const unit = percent ? "%" : "";
    const place = short(f.place, 80), n = f.participants && f.participants > 0 && numbersFound(String(f.participants), whole) ? f.participants : null;
    const inText = new Set(words(whole));
    figures.push({
      id: `${p.n}-${figures.length}`, field: field.id, value, shown: `${f.value}${unit}`, ci: hasCi ? `${f.ci_low}${unit} to ${f.ci_high}${unit}` : null, n,
      place: place && words(place).some((w) => inText.has(w)) ? place : null,
      population: numbersFound(f.population ?? "", whole) ? short(f.population, 160) : null,
      // How many people is known, so that warning is worked out here and not left to the AI.
      cautions: (Object.keys(CAUTIONS) as Caution[]).filter((c) => (c === "small_sample" ? (n !== null ? n < SMALL : f.cautions.includes(c)) : f.cautions.includes(c))), quote: quote.slice(0, 600), ...(p.page ? { page: p.page } : {}),
      label: p.label, title: p.title, year: p.year, link: p.link, refId: p.refId, record: p.record,
    });
  }
  // Figures from a selected group come after the rest, whatever order the AI gave.
  const late = (f: Figure) => Number(f.cautions.includes("selected_group"));
  return { figures: figures.sort((a, b) => late(a) - late(b)).slice(0, 12), dropped };
}

const STOP = new Set(("to determine assess estimate describe evaluate identify find establish examine investigate explore measure compare the a an of in at on for and or with among between by from their "
  + "its is are was were this that these those what which how does do study patients attending presenting seen admitted factors screened diagnosed proportion percentage magnitude burden any all stage number specific general objective associated").split(" "));
/** Search words for the databases, from the objective: its topic and population, without the study's own site. The researcher can edit them. */
export function searchWords(objective: string, method: SizeMethod | "none"): string {
  // "... at Kawempe National Referral Hospital, Uganda" would only find studies from that hospital.
  const topic = objective.replace(/\s+(?:at|in|from|to|attending|within)\s+(?:the\s+)?\p{Lu}\p{Ll}[\s\S]*$/u, "").replace(/\s+(?:at|attending)\s+(?:the\s+)?\p{Lu}{2,}[\s\S]*$/u, "").replace(/[()"[\]]/g, " ");
  const kept = (topic.match(/[\p{L}\p{N}-]+/gu) ?? []).filter((w) => !STOP.has(w.toLowerCase()));
  const has = (w: string) => kept.some((x) => x.toLowerCase() === w);
  const extra = method === "single_proportion" && !has("prevalence") && !has("incidence") ? ["prevalence"] : method === "diagnostic" && !has("sensitivity") ? ["sensitivity"] : [];
  return [...extra, ...kept].slice(0, 6).join(" ").slice(0, 200);
}
