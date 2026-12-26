import { describe, expect, it } from "vitest";
import { analysisFacts, certaintyOf, cleanDomains, cleanUpgrades, correspondingRisk, domainHints, gradeReasons, sofTable, type GradeOutcome } from "../grade";

const base: GradeOutcome = {
  id: "o", name: "Visual acuity", importance: "critical", start: "high", domains: {}, upgrades: {}, analysisId: null, assumedRisk: null,
  participants: null, studies: null, effectNote: "", comments: "",
};
const all = (level: "not_serious" | "serious" | "very_serious") => ({ rob: { level, reason: "" }, inconsistency: { level: "not_serious" as const, reason: "" }, indirectness: { level: "not_serious" as const, reason: "" }, imprecision: { level: "not_serious" as const, reason: "" }, publication: { level: "not_serious" as const, reason: "" } });

describe("GRADE certainty", () => {
  it("starts trials high and goes down one level per serious concern and two per very serious one", () => {
    expect(certaintyOf({ ...base, domains: all("not_serious") })).toMatchObject({ certainty: "high", complete: true });
    expect(certaintyOf({ ...base, domains: all("serious") }).certainty).toBe("moderate");
    expect(certaintyOf({ ...base, domains: { ...all("very_serious"), imprecision: { level: "serious", reason: "" } } }).certainty).toBe("very_low");
    expect(certaintyOf({ ...base, domains: { ...all("very_serious"), imprecision: { level: "very_serious", reason: "" } } }).certainty).toBe("very_low");
    expect(certaintyOf({ ...base, domains: { rob: { level: "serious", reason: "" } } })).toMatchObject({ certainty: "moderate", complete: false });
  });
  it("starts observational evidence low and raises it only when nothing lowers it, by two levels at most", () => {
    const obs = { ...base, start: "low" as const, domains: all("not_serious") };
    expect(certaintyOf(obs).certainty).toBe("low");
    expect(certaintyOf({ ...obs, upgrades: { large: 1 } }).certainty).toBe("moderate");
    expect(certaintyOf({ ...obs, upgrades: { large: 2, dose: 1 } })).toMatchObject({ certainty: "high", up: 2 });
    expect(certaintyOf({ ...obs, domains: all("serious"), upgrades: { large: 2 } })).toMatchObject({ certainty: "very_low", up: 0 });
    expect(certaintyOf({ ...base, domains: all("not_serious"), upgrades: { large: 2 } }).up).toBe(0);
  });
  it("keeps only known judgements", () => {
    expect(cleanDomains({ rob: { level: "serious", reason: "  Most weight from open-label trials " }, imprecision: { level: "huge" }, other: { level: "serious" } })).toEqual({ rob: { level: "serious", reason: "Most weight from open-label trials" } });
    expect(cleanUpgrades({ large: 2, dose: 2, confounding: "1", nonsense: 1 })).toEqual({ large: 2, confounding: 1 });
    expect(gradeReasons({ ...base, domains: { rob: { level: "very_serious", reason: "All trials unblinded." } } })).toEqual(["Risk of bias: down two levels. All trials unblinded."]);
  });
});

describe("absolute effects (Cochrane Handbook 14.1.5.1)", () => {
  it("from a risk ratio and from an odds ratio", () => {
    expect(correspondingRisk("RR", 0.5, 200)).toBeCloseTo(100, 10);
    expect(correspondingRisk("OR", 0.5, 200)).toBeCloseTo(111.111111, 5);
    expect(correspondingRisk("RR", 10, 200)).toBe(1000);
  });
});

describe("Summary of findings", () => {
  const facts = { a1: analysisFacts({ title: "BCG", config: { input: "binary", measure: "RR" }, result: { keyResults: { k: 13, estimate: 0.49, ci_lower: 0.34, ci_upper: 0.7, I2: 92.2, pi_lower: 0.15, pi_upper: 1.55, egger_p: 0.19 } } }) };
  it("reads the facts a saved meta-analysis gives and shows them beside the domains", () => {
    expect(facts.a1).toMatchObject({ measure: "RR", k: 13, ratio: true, eggerP: 0.19 });
    const h = domainHints(facts.a1);
    expect(h.inconsistency).toBe("From the analysis: I² = 92%; prediction interval 0.15 to 1.55, which includes no effect.");
    expect(h.imprecision).toBe("From the analysis: 13 studies; 95% CI 0.34 to 0.70.");
    expect(h.publication).toBe("From the analysis: Egger's test p = 0.190.");
    expect(domainHints(null)).toEqual({});
  });
  it("lists critical outcomes first, with absolute effects, certainty and footnotes", () => {
    const outcomes: GradeOutcome[] = [
      { ...base, id: "x", name: "Adverse events", importance: "important", effectNote: "No serious events in any study", studies: 4, participants: 320, domains: all("not_serious") },
      { ...base, id: "y", name: "Tuberculosis", analysisId: "a1", assumedRisk: 10, participants: 357347, domains: { ...all("serious"), rob: { level: "serious", reason: "Allocation not concealed in 6 trials." } } },
    ];
    const t = sofTable(outcomes, facts);
    expect(t.rows.map((r) => r[0])).toEqual(["Tuberculosis", "Adverse events"]);
    expect(t.rows[0]).toEqual(["Tuberculosis", "RR 0.49 (0.34 to 0.70)", "10 per 1000", "5 per 1000 (3 to 7)", "357,347 (13 studies)", "⊕⊕⊕◯ Moderate (notes 1)", ""]);
    expect(t.rows[1]).toEqual(["Adverse events", "No serious events in any study", "", "", "320 (4 studies)", "⊕⊕⊕⊕ High", ""]);
    expect(t.notes[0]).toBe("1. Tuberculosis: Risk of bias: down one level. Allocation not concealed in 6 trials.");
  });
});
