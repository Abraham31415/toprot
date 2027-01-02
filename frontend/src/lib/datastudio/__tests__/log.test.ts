import { describe, expect, it } from "vitest";
import { adjustPhrase, buildLog, logText, opLine, readSuggestion, type LogAnalysis, type LogVersion, type Suggestion } from "../log";
import { eyeSurvey } from "../analyse/__tests__/made-up";

const v = (no: number, at: string, operations: LogVersion["operations"]): LogVersion => ({ id: `v${no}`, version_no: no, created_at: at, change_description: "", operations });
const a = (over: Partial<LogAnalysis>): LogAnalysis => ({ id: "a1", title: "Factors associated with Visual impairment", method: "prevalence_ratios", created_at: "2027-01-02T10:00:00Z", version_id: "v2", status: "completed", config: {}, result: null, ...over });
const s = (over: Partial<Suggestion>): Suggestion => ({ id: "s1", analysis_id: "a1", from_step: "results", to_step: "analyse", title: "Smaller model", why: "Too few events.", method: "prevalence_ratios", params: {}, request: null, status: "open", created_at: "2027-01-02T11:00:00Z", ...over });

describe("the analysis log", () => {
  it("puts data steps, analyses and suggestions in order, each with why it was done", () => {
    const entries = buildLog(
      [v(1, "2027-01-01T09:00:00Z", []), v(2, "2027-01-01T12:00:00Z", [
        { op: "compute", name: "vi", label: "Visual impairment", expr: "va_worse >= 3", note: 'Asked in Prepare with AI: "visual impairment as worse than 6/18"' },
        { op: "set_variable", name: "age", patch: { label: "Age" } }, { op: "set_variable", name: "sex", patch: { label: "Sex" } },
        { op: "sort", by: [{ name: "age", desc: false }] },
      ])],
      [a({ config: { adjustRule: "protocol", adjusted: ["diabetes", "age"] }, result: { why: "Objective 1 asks for factors." } }), a({ id: "a0", status: "failed" })],
      [s({})],
      (n) => ({ age: "Age (years)", diabetes: "Diabetes" })[n] ?? n,
    );
    expect(entries.map((e) => e.kind)).toEqual(["step", "step", "analysis", "suggestion"]);
    expect(entries[0]).toMatchObject({ version: 2, text: "Made vi (Visual impairment) = va_worse >= 3", why: 'Asked in Prepare with AI: "visual impairment as worse than 6/18"' });
    expect(entries[1].text).toBe("Changed the labels or settings of 2 columns");
    expect(entries[2]).toMatchObject({ version: 2, text: "Factors associated with Visual impairment, adjusted for Diabetes and Age (years) (chosen as: main exposure and the protocol's confounders)", why: "Objective 1 asks for factors." });
    expect(entries[3]).toMatchObject({ text: "The results chat suggested for the Statistical Laboratory: Smaller model", status: "open" });
    const text = logText(entries);
    expect(text).toContain("- Data step, version 2: Made vi (Visual impairment) = va_worse >= 3. Why: Asked in Prepare with AI");
    expect(text).toContain("- Suggestion (waiting for the researcher): The results chat suggested");
  });
  it("keeps the newest entries when the log is long, and says how many were left out", () => {
    const many = buildLog([v(1, "2027-01-01T00:00:00Z", Array.from({ length: 80 }, (_, i) => ({ op: "rename" as const, from: `a${i}`, to: `b${i}` })))], [], []);
    const text = logText(many, 300);
    expect(text).toMatch(/^\(\d+ older entries left out\)\n/);
    expect(text).toContain("Renamed a79 to b79");
    expect(text).not.toContain("Renamed a0 to b0.");
  });
  it("carries a too-large model's events per coefficient, so the AI steps can propose a smaller one", () => {
    const [e] = buildLog([], [a({ config: { adjusted: ["age", "sex"] }, result: { modelCheck: "4.4 events (in the smaller outcome group) for each of the 13 coefficients in the adjusted model. Fewer than 10: the adjusted estimates may be biased and unstable." } })], []);
    expect(e.text).toBe("Factors associated with Visual impairment, adjusted for age and sex (chosen as: you pick). Adjusted model: 4.4 events (in the smaller outcome group) for each of the 13 coefficients in the adjusted model. Fewer than 10: the adjusted estimates may be biased and unstable");
  });
  it("says how the adjusted factors were chosen, and crude only when none were", () => {
    expect(adjustPhrase("associated_factors", { adjustRule: "p", adjusted: ["age"], cutoff: 0.1 })).toBe("adjusted for age (chosen as: factors with a crude p-value below 0.1)");
    expect(adjustPhrase("associated_factors", { adjusted: [] })).toBe("crude only");
    expect(adjustPhrase("ttest_ind", { adjusted: ["age"] })).toBe("");
    expect(opLine({ op: "sort", by: [{ name: "age", desc: true }] })).toBeNull();
  });
});

describe("suggestions from one step to another", () => {
  const d = eyeSurvey();
  const raw = { to: "analyse" as const, title: " Smaller  model ", why: "Too few events.", request: "", method: "prevalence_ratios" as const, outcome: "poor_vision", event: "", exposure: "", by: "", time: "", variables: [], factors: ["diabetes", "age", "district"], adjusted: ["diabetes", "age"], tests: [], adjust_rule: "pick" as const };
  it("keeps an analysis only when it passes the same checks as a run", () => {
    expect(readSuggestion(raw, d)).toMatchObject({ to: "analyse", title: "Smaller model", method: "prevalence_ratios", params: { outcome: "poor_vision", factors: ["diabetes", "age", "district"], adjusted: ["diabetes", "age"], adjustRule: "pick" } });
    expect(readSuggestion({ ...raw, factors: ["blood_sugar"] }, d)).toBeNull();
    expect(readSuggestion({ ...raw, method: "" }, d)).toBeNull();
    expect(readSuggestion({ ...raw, to: "" }, d)).toBeNull();
  });
  it("keeps a request for Prepare as written, and nothing without one", () => {
    expect(readSuggestion({ ...raw, to: "prepare", request: "Group district into urban and rural" }, null)).toEqual({ to: "prepare", title: "Smaller model", why: "Too few events.", request: "Group district into urban and rural" });
    expect(readSuggestion({ ...raw, to: "prepare" }, null)).toBeNull();
  });
});
