import { beforeEach, describe, expect, it, vi } from "vitest";
import { chartText, readChart, toChartSpec, type RawChart } from "../chart-ai";
import { readAnalysePlan } from "../analyse/plan";
import { eyeSurvey } from "../analyse/__tests__/made-up";

const d = eyeSurvey();
const chart = (over: Partial<RawChart>): RawChart => ({ kind: "box", x: "", y: "", group: "", variables: [], stat: "", fit: false, display: "", reason: "", ...over });

describe("a chart AI chose, as the Studio's own settings", () => {
  it("keeps only the fields the chart uses and draws it once", () => {
    expect(toChartSpec(chart({ kind: "box", y: "age", group: "poor_vision", x: "sex", variables: ["iop"] }), d)).toEqual({ kind: "box", y: "age", group: "poor_vision" });
    expect(toChartSpec(chart({ kind: "bar", x: "poor_vision", group: "district", stat: "percent" }), d)).toEqual({ kind: "bar", x: "poor_vision", group: "district", stat: "percent" });
    expect(toChartSpec(chart({ kind: "scatter", x: "age", y: "iop", fit: true }), d)).toEqual({ kind: "scatter", x: "age", y: "iop", fit: true });
    expect(toChartSpec(chart({ kind: "heatmap", variables: ["age", "iop", "age"] }), d)).toEqual({ kind: "heatmap", variables: ["age", "iop"] });
  });
  it("refuses a column that is not there or a chart the data cannot draw, with the reason", () => {
    expect(readChart(chart({ kind: "histogram", x: "blood_sugar" }), d)).toEqual({ ok: false, error: 'Histogram: There is no column called "blood_sugar".' });
    expect(readChart(chart({ kind: "histogram", x: "sex" }), d)).toEqual({ ok: false, error: 'Histogram: "Sex" must be numeric for this chart.' });
    expect(readChart(chart({ kind: "box", y: "iop", group: "sex", reason: "  Pressure   by sex. " }), d)).toEqual({ ok: true, spec: { kind: "box", y: "iop", group: "sex" }, reason: "Pressure by sex." });
  });
});

describe("what Describe your chart sends", () => {
  it("sends the columns the request names first, never a row or a private column", () => {
    const s = chartText(d, "Intraocular pressure by diabetes");
    expect(s.text).toContain("REQUEST: Intraocular pressure by diabetes");
    expect(s.text).toMatch(/- iop \| Intraocular pressure/);
    expect(s.text).not.toMatch(/Okello|EYE-10|full_name|study_id/);
    expect(s.private).toBe(2);
  });
});

describe("figures in Analyse with AI's plan", () => {
  const item = { objective_ref: "", method: "table1" as const, reason: "", check_first: "", outcome: "", event: "", exposure: "", by: "", time: "", variables: ["age", "sex"], factors: [], adjusted: [], tests: [], adjust_rule: "" as const };
  it("keeps one checked figure per objective and leaves out one that cannot be drawn", () => {
    const plan = readAnalysePlan({ message: "", items: [item], figures: [
      { ...chart({ kind: "box", y: "iop", group: "diabetes", reason: "Pressure by diabetes." }), objective_ref: "o3" },
      { ...chart({ kind: "histogram", x: "iop" }), objective_ref: "o3" },
      { ...chart({ kind: "histogram", x: "blood_sugar" }), objective_ref: "o1" },
    ] }, d, { tier: "standard", objectives: ["o1", "o3"] });
    expect(plan.figures).toEqual([{ objectiveRef: "o3", spec: { kind: "box", y: "iop", group: "diabetes" }, label: "Box plot", reason: "Pressure by diabetes." }]);
    expect(plan.left).toEqual(['Figure, Histogram: There is no column called "blood_sugar".']);
  });
});

// The server action, with the data, the access check and the AI call replaced by fakes.
const t = vi.hoisted(() => ({ model: {} as unknown, asked: "" }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/collab/access", () => ({ requireProject: async () => ({ ok: true, supabase: {}, userId: "u1" }) }));
vi.mock("@/lib/datastudio/server", async () => ({ getVersion: async () => ({ id: "v1" }), loadVersionData: async () => (await import("../analyse/__tests__/made-up")).eyeSurvey() }));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async () => ({ value: t.model, usage: {} }) }));
vi.mock("@/lib/ai", async () => ({
  ...(await import("@/lib/ai/untrusted")),
  runAiOperation: async (o: { feature: string; call: (a: object) => Promise<{ value: unknown }> }) => { t.asked = o.feature; return { ok: true, value: (await o.call({ model: "m", maxOutputTokens: 1 })).value, chargedCredits: 2 }; },
}));
const ID = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { process.env.ANTHROPIC_API_KEY = "x"; });

describe("suggestChart", () => {
  it("returns the checked chart and its reason, metered as Analyse with AI", async () => {
    const { suggestChart } = await import("@/app/studies/[id]/data/chart-actions");
    t.model = { chart: chart({ kind: "box", y: "age", group: "poor_vision", reason: "Age by visual impairment." }), message: "" };
    expect(await suggestChart(ID, ID, ID, { request: "age by visual impairment" }, "key-12345678")).toMatchObject({ ok: true, spec: { kind: "box", y: "age", group: "poor_vision" }, reason: "Age by visual impairment.", credits: 2 });
    expect(t.asked).toBe("data_analyse");
  });
  it("says so when the chart AI chose cannot be drawn", async () => {
    const { suggestChart } = await import("@/app/studies/[id]/data/chart-actions");
    t.model = { chart: chart({ kind: "scatter", x: "sex", y: "age" }), message: "" };
    expect(await suggestChart(ID, ID, ID, { request: "sex and age" }, "key-12345678")).toEqual({ ok: false, error: 'The chart AI chose could not be drawn: Scatter plot: "Sex" must be numeric for this chart.' });
    expect(await suggestChart(ID, ID, ID, { request: "x" }, "key-12345678")).toEqual({ ok: false, error: "Invalid request." });
  });
});
