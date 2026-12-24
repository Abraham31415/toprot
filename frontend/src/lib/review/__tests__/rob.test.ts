import { describe, expect, it } from "vitest";
import { applicabilityOverall, checklistCounts, cleanAnswers, cleanChecklistAnswers, cleanStarAnswers, nosRating, plotRows, starCounts, suggestedFor, suggestedOverall, summarySvg, toolById, toolFromProtocol, trafficLightSvg, TOOLS, type ChecklistTool, type JudgementTool, type StarTool } from "../rob";

const rob2 = toolById("rob2") as JudgementTool;
const robins = toolById("robins_i") as JudgementTool;
const quadas = toolById("quadas2") as JudgementTool;
const nosCohort = toolById("nos_cohort") as StarTool;
const nosCc = toolById("nos_case_control") as StarTool;
const all = (tool: JudgementTool, level: string, over: Record<string, string> = {}) =>
  Object.fromEntries(tool.domains.map((d) => [d.id, { level: over[d.id] ?? level, support: "" }]));

describe("tools", () => {
  it("have the domains the published tools use", () => {
    expect(rob2.domains.length).toBe(5);
    expect(robins.domains.length).toBe(7);
    expect(quadas.domains.filter((d) => !d.applicability).length).toBe(4);
    expect(quadas.domains.filter((d) => d.applicability).length).toBe(3);
    // Newcastle-Ottawa: at most 4 selection, 2 comparability and 3 outcome or exposure stars.
    for (const t of [nosCohort, nosCc]) {
      const best = Object.fromEntries(t.items.map((i) => [i.id, [...i.options].sort((a, b) => b.stars - a.stars)[0].id]));
      expect(starCounts(t, best)).toEqual({ byDomain: { selection: 4, comparability: 2, outcome: 3 }, total: 9, answered: 9 });
    }
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
  });
  it("are recognised from the protocol's risk of bias field", () => {
    expect(toolFromProtocol("Cochrane RoB 2 (randomised trials)")).toBe("rob2");
    expect(toolFromProtocol("ROBINS-I (non-randomised studies)")).toBe("robins_i");
    expect(toolFromProtocol("QUADAS-2 (diagnostic accuracy)")).toBe("quadas2");
    expect(toolFromProtocol("Newcastle-Ottawa Scale")).toBe("nos_cohort");
    expect(toolFromProtocol("Newcastle-Ottawa Scale for case-control studies")).toBe("nos_case_control");
  });
});

describe("suggested overall judgement", () => {
  it("RoB 2: the worst domain", () => {
    expect(suggestedOverall(rob2, all(rob2, "low"))).toBe("low");
    expect(suggestedOverall(rob2, all(rob2, "low", { d3: "some" }))).toBe("some");
    expect(suggestedOverall(rob2, all(rob2, "some", { d5: "high" }))).toBe("high");
    expect(suggestedOverall(rob2, { d1: { level: "low", support: "" } })).toBeNull();
  });
  it("ROBINS-I: critical, then serious, then no information, then moderate", () => {
    expect(suggestedOverall(robins, all(robins, "low"))).toBe("low");
    expect(suggestedOverall(robins, all(robins, "low", { d1: "moderate" }))).toBe("moderate");
    expect(suggestedOverall(robins, all(robins, "moderate", { d5: "ni" }))).toBe("ni");
    expect(suggestedOverall(robins, all(robins, "ni", { d2: "serious" }))).toBe("serious");
    expect(suggestedOverall(robins, all(robins, "serious", { d7: "critical" }))).toBe("critical");
  });
  it("QUADAS-2: risk of bias domains only, applicability apart", () => {
    const a = all(quadas, "low", { a1: "high" });
    expect(suggestedOverall(quadas, a)).toBe("low");
    expect(applicabilityOverall(quadas, a)).toBe("high");
    expect(suggestedOverall(quadas, all(quadas, "low", { d2: "unclear" }))).toBe("unclear");
    expect(suggestedOverall(quadas, all(quadas, "unclear", { d4: "high" }))).toBe("high");
    expect(applicabilityOverall(rob2, all(rob2, "low"))).toBeNull();
  });
});

describe("Newcastle-Ottawa rating", () => {
  const answers = (sel: number, cmp: number, out: number) => {
    const a: Record<string, string> = {};
    const none = (id: string) => nosCohort.items.find((x) => x.id === id)!.options.find((o) => o.stars === 0)!.id;
    ["s1", "s2", "s3", "s4"].forEach((id, i) => { a[id] = i < sel ? "a" : none(id); });
    a.c1 = cmp >= 1 ? "yes" : "no"; a.c2 = cmp >= 2 ? "yes" : "no";
    ["o1", "o2", "o3"].forEach((id, i) => { a[id] = i < out ? "a" : none(id); });
    return a;
  };
  it("follows the good, fair and poor thresholds", () => {
    expect(starCounts(nosCohort, answers(3, 1, 2)).byDomain).toEqual({ selection: 3, comparability: 1, outcome: 2 });
    expect(nosRating(nosCohort, answers(4, 2, 3))).toBe("good");
    expect(nosRating(nosCohort, answers(3, 1, 2))).toBe("good");
    expect(nosRating(nosCohort, answers(2, 1, 3))).toBe("fair");
    expect(nosRating(nosCohort, answers(1, 2, 3))).toBe("poor");
    expect(nosRating(nosCohort, answers(4, 0, 3))).toBe("poor");
    expect(nosRating(nosCohort, answers(4, 2, 1))).toBe("poor");
  });
  it("waits until every item is answered", () => {
    expect(nosRating(nosCohort, { s1: "a" })).toBeNull();
  });
});

describe("cleaning", () => {
  it("keeps only known domains, levels and options", () => {
    expect(cleanAnswers(rob2, { d1: { level: "low", support: " random numbers " }, d2: { level: "serious" }, zz: { level: "low" } }))
      .toEqual({ d1: { level: "low", support: "random numbers" } });
    expect(cleanStarAnswers(nosCohort, { s1: "a", s2: "z", nope: "a" })).toEqual({ s1: "a" });
  });
});

describe("plots", () => {
  it("draws one row per study with the suggested overall, and a summary bar per domain", () => {
    const rows = plotRows(rob2, [
      { label: "Okello 2020", answers: all(rob2, "low"), overall: null },
      { label: "Namuli <2022>", answers: all(rob2, "low", { d2: "high" }), overall: null },
      { label: "Not done", answers: {}, overall: null },
    ]);
    expect(rows.map((r) => r.overall.text)).toEqual(["Low risk", "High risk", ""]);
    const svg = trafficLightSvg(rob2, rows);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("Namuli &lt;2022&gt;");
    expect(svg).toContain("D5: Selection of the reported result");
    const sum = summarySvg(rob2, rows);
    expect(sum).toContain("Overall");
    expect(sum).toContain("Studies: 3");
  });
  it("shows stars per domain for the Newcastle-Ottawa Scale", () => {
    const rows = plotRows(nosCohort, [{ label: "A 2019", answers: { s1: "a", s2: "a", s3: "a", s4: "a", c1: "yes", c2: "no", o1: "a", o2: "a", o3: "a" }, overall: null }]);
    expect(rows[0].cells.map((c) => c.text)).toEqual(["4", "1", "3"]);
    expect(rows[0].overall.text).toBe("Good");
  });
});

describe("appraisal checklists and cross-sectional Newcastle-Ottawa", () => {
  const jbi = toolById("jbi_cross_sectional") as ChecklistTool;
  const xs = toolById("nos_cross_sectional") as StarTool;
  it("have the published number of questions", () => {
    const n = Object.fromEntries(TOOLS.filter((t) => t.kind === "checklist").map((t) => [t.id, t.domains.length]));
    expect(n).toEqual({ jbi_cross_sectional: 8, jbi_prevalence: 9, jbi_cohort: 11, jbi_case_control: 10, jbi_case_series: 10, jbi_qualitative: 10, casp_qualitative: 10 });
  });
  it("record answers and suggest no overall result", () => {
    const ans = cleanChecklistAnswers(jbi, { q1: "yes", q2: "no", q3: "maybe", q99: "yes" });
    expect(ans).toEqual({ q1: "yes", q2: "no" });
    expect(checklistCounts(jbi, ans)).toEqual({ byAnswer: { yes: 1, no: 1, unclear: 0, na: 0 }, answered: 2 });
    expect(suggestedFor(jbi, ans)).toBeNull();
    const rows = plotRows(jbi, [{ label: "A 2020", answers: ans, overall: "include" }]);
    expect(rows[0].cells.slice(0, 3).map((c) => c.tone)).toEqual(["low", "high", null]);
    expect(rows[0].overall.text).toBe("Include");
    expect(trafficLightSvg(jbi, rows)).toContain("Q8: Appropriate statistical analysis");
  });
  it("cross-sectional Newcastle-Ottawa: up to 10 stars in Herzog's bands", () => {
    const best = Object.fromEntries(xs.items.map((i) => [i.id, [...i.options].sort((a, b) => b.stars - a.stars)[0].id]));
    expect(starCounts(xs, best)).toEqual({ byDomain: { selection: 5, comparability: 2, outcome: 3 }, total: 10, answered: 8 });
    expect(nosRating(xs, best)).toBe("very_good");
    const seven = { ...best, s2: "b", s3: "b", c2: "no" };
    expect(starCounts(xs, seven).total).toBe(7);
    expect(nosRating(xs, seven)).toBe("good");
    expect(nosRating(xs, { ...seven, o1: "c", o2: "b" })).toBe("satisfactory");
    expect(nosRating(xs, { ...seven, s4: "c", o1: "d" })).toBe("unsatisfactory");
  });
  it("are found from the protocol's field", () => {
    expect(toolFromProtocol("JBI critical appraisal checklists for prevalence studies")).toBe("jbi_prevalence");
    expect(toolFromProtocol("JBI checklist for analytical cross-sectional studies")).toBe("jbi_cross_sectional");
    expect(toolFromProtocol("JBI critical appraisal checklists")).toBeNull();
    expect(toolFromProtocol("CASP checklists")).toBe("casp_qualitative");
    expect(toolFromProtocol("Newcastle-Ottawa Scale adapted for cross-sectional studies")).toBe("nos_cross_sectional");
  });
});
