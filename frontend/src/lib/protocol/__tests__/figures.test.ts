import { describe, expect, it } from "vitest";
import { buildBlockContent } from "@/lib/writing/protocol-blocks";
import { buildFiguresUser, neededFields, searchWords, verifyFigures, type FigurePaper, type FiguresOutput } from "../figures";
import { SIZE_METHODS, cleanObjectiveSizes, objectiveSizeText } from "../objective-sample-size";

const paper = (n: number, text: string, over: Partial<FigurePaper> = {}): FigurePaper => ({ n, label: `Paper ${n}`, title: `Title ${n}`, text, year: 2023, link: null, refId: `ref-${n}`, record: null, ...over });
const papers = [
  paper(1, "A total of 565 participants in Budde subcounty were asked. The prevalence of self-reported hypertension was 18.9% (95% CI 15.8 to 22.4)."),
  paper(2, "Mean score was 24.5 (SD 6.2). The odds ratio was 2.26. A proportion of 0.31 was exposed."),
];
type F = FiguresOutput["figures"][number];
const fig = (over: Partial<F>): F => ({ paper: 1, input: "p", value: 18.9, unit: "percent", ci_low: 15.8, ci_high: 22.4, participants: 565, place: "Budde, Uganda", population: "Adults, self-reported", cautions: ["self_reported"], quote: "The prevalence of self-reported hypertension was 18.9%", ...over });
const one = (over: Partial<F>, method: Parameters<typeof neededFields>[0] = "single_proportion") => verifyFigures({ figures: [fig(over)] }, papers, neededFields(method));

describe("neededFields", () => {
  it("asks for published inputs only, for every formula", () => {
    for (const m of SIZE_METHODS) {
      const ids = neededFields(m.id).map((f) => f.id);
      expect(ids.length, m.id).toBeGreaterThan(0);
      for (const own of ["d", "conf", "power", "ratio"]) expect(ids).not.toContain(own);
      expect(new Set([...ids, "d", "conf", "power", "ratio"])).toEqual(new Set([...m.fields.map((f) => f.id), "d", "conf", "power", "ratio"]));
    }
    expect(neededFields("none")).toEqual([]);
  });
});

describe("verifyFigures", () => {
  it("keeps a confirmed figure as the formula takes it, with its details", () => {
    expect(one({}).figures[0]).toMatchObject({ field: "p", value: 0.189, shown: "18.9%", ci: "15.8% to 22.4%", n: 565, place: "Budde, Uganda", refId: "ref-1", cautions: ["self_reported"] });
  });
  it("drops a figure with an invented quote, a number not in its quote, an unknown paper or an input not asked for", () => {
    for (const bad of [{ quote: "The prevalence was 18.9% among nurses" }, { value: 28.9 }, { quote: "A total of 565 participants" }, { paper: 9 }, { input: "d" }, { paper: 2 }]) expect(one(bad)).toEqual({ figures: [], dropped: 1 });
  });
  it("never takes a count as a proportion, or a percentage as an odds ratio", () => {
    expect(one({ value: 565, unit: "number", quote: "A total of 565 participants" }).figures).toEqual([]);
    expect(one({ input: "or" }, "odds_ratio").figures).toEqual([]);
    expect(one({ paper: 2, value: 24.5, unit: "percent", quote: "Mean score was 24.5 (SD 6.2)" }).figures).toEqual([]);
  });
  it("accepts a standard deviation, an odds ratio and a proportion printed as a decimal", () => {
    const rest = { paper: 2, ci_low: null, ci_high: null, participants: null, place: null, population: null, cautions: [] };
    expect(one({ ...rest, input: "sd", value: 6.2, unit: "number", quote: "Mean score was 24.5 (SD 6.2)" }, "single_mean").figures[0].value).toBe(6.2);
    expect(one({ ...rest, input: "or", value: 2.26, unit: "number", quote: "The odds ratio was 2.26" }, "odds_ratio").figures[0].value).toBe(2.26);
    expect(one({ ...rest, value: 0.31, unit: "number", quote: "A proportion of 0.31 was exposed" }).figures[0]).toMatchObject({ value: 0.31, shown: "0.31" });
  });
  it("warns about few people from the number itself, and puts a selected group last", () => {
    const small = paper(3, "Of these 83 infants, 54 (65%) had any ROP.");
    const r = verifyFigures({ figures: [fig({ paper: 3, value: 65, ci_low: null, ci_high: null, participants: 83, quote: "54 (65%) had any ROP", cautions: ["selected_group"] }), fig({ cautions: ["small_sample"] })] }, [...papers, small], neededFields("single_proportion"));
    expect(r.figures.map((f) => [f.shown, f.cautions])).toEqual([["18.9%", []], ["65%", ["selected_group", "small_sample"]]]);
  });
  it("blanks details the paper does not give, and lists a figure once", () => {
    expect(one({ ci_low: 10, participants: 900, place: "Nairobi", population: "Aged 45 to 60" }).figures[0]).toMatchObject({ ci: null, n: null, place: null, population: null });
    expect(verifyFigures({ figures: [fig({}), fig({})] }, papers, neededFields("single_proportion")).figures).toHaveLength(1);
  });
});

describe("the request", () => {
  it("sends the papers as untrusted data with the inputs by id", () => {
    const u = buildFiguresUser({ objective: "O", title: "T" }, neededFields("odds_ratio"), papers);
    expect(u).toMatch(/untrusted/); expect(u).toContain("- p0:"); expect(u).toContain("[Paper 2]");
  });
  it("searches for the topic and population, not the study's own site", () => {
    expect(searchWords("To determine the prevalence of retinopathy of prematurity among preterm infants at Kawempe National Referral Hospital", "single_proportion")).toBe("prevalence retinopathy prematurity preterm infants");
    expect(searchWords("To describe hypertension in adults", "single_proportion")).toBe("prevalence hypertension adults");
    expect(searchWords("To assess factors associated with neonatal sepsis among newborns admitted to Mulago", "odds_ratio")).toBe("neonatal sepsis newborns");
    expect(searchWords("To determine the prevalence of depression in HIV patients in Kampala", "single_proportion")).toBe("prevalence depression HIV");
    expect(searchWords("To determine the proportion of screened preterm infants diagnosed with any stage of ROP at KNRH", "single_proportion")).toBe("prevalence preterm infants ROP");
  });
});

describe("a figure's source", () => {
  const R = "11111111-1111-4111-8111-111111111111", REF = "22222222-2222-4222-8222-222222222222";
  const objectives = [{ ref: R, objective_type: "secondary" as const, description: "To determine the prevalence of hypertension" }];
  const source = { value: 0.189, shown: "18.9%", refId: REF, label: "Kato et al. 2023", detail: "adults, self-reported, 565 participants" };
  const raw = (p: number, s: unknown = source) => ({ calcs: { [R]: { method: "single_proportion", inputs: { p, d: 0.05, conf: 0.95 }, sources: { p: s } } }, adjust: {} });
  it("is kept with the number it gave, and dropped once the number is changed", () => {
    expect(cleanObjectiveSizes(raw(0.189)).calcs[R].sources).toEqual({ p: source });
    expect(cleanObjectiveSizes(raw(0.25)).calcs[R].sources).toBeUndefined();
    expect(cleanObjectiveSizes(raw(0.189, { ...source, refId: "x" })).calcs[R].sources).toBeUndefined();
  });
  it("is cited in the protocol, inside its sentence", () => {
    expect(objectiveSizeText(objectives, raw(0.189))!.sources[0].text).toBe("For specific objective 1, the expected proportion (18.9%) was taken from an earlier study: adults, self-reported, 565 participants ");
    const nodes = JSON.stringify(buildBlockContent("sample_size", { objectives, objective_sample_sizes: raw(0.189) } as never));
    expect(nodes).toContain(`{"type":"citation","attrs":{"items":[{"id":"${REF}"}]}}`);
  });
});
