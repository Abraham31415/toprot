import { beforeEach, describe, expect, it, vi } from "vitest";
import { eyeSurvey } from "../analyse/__tests__/made-up";

const t = vi.hoisted(() => ({ access: {} as Record<string, unknown>, asked: null as null | { feature: string }, user: "", outcome: null as unknown, model: {} as unknown, objectives: [] as unknown[] }));
// A query builder that answers each table the way the Data Studio page reads it.
const db = { from: (table: string) => {
  const rows = table === "protocol_objectives" ? t.objectives : table === "protocol_variables" ? [{ variable_slug: "vi", variable_name: "Visual impairment", variable_type: "binary", role: "outcome", unit: null, description: null }]
    : table === "ds_variable_mappings" ? [{ variable_slug: "vi", column_name: "poor_vision" }] : [];
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "in", "order", "limit"]) q[k] = () => q;
  q.maybeSingle = async () => ({ data: table === "protocol_versions" ? { id: "p1", study_design: "Cross-sectional", research_question: null, analysis_plan: [] } : null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows }).then(ok);
  return q;
} };
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/collab/access", () => ({ requireProject: async (_: string, need: string) => (t.access.ok && need === "write" ? { ok: true, supabase: db, userId: "u1" } : t.access) }));
vi.mock("@/lib/datastudio/server", () => ({ getVersion: async () => ({ id: "v1" }), loadVersionData: async () => eyeSurvey(), projectLimits: async () => ({ method_tier: "standard" }) }));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async (_c: unknown, a: { user: string }) => { t.user = a.user; return { value: t.model, usage: {} }; } }));
vi.mock("@/lib/ai", async () => ({
  ...(await import("@/lib/ai/untrusted")),
  runAiOperation: async (o: { feature: string; call: (a: object) => Promise<{ value: unknown }> }) => { t.asked = o; return t.outcome ?? { ok: true, value: (await o.call({ model: "m", maxOutputTokens: 1 })).value, chargedCredits: 9 }; },
}));
import { analyseWithAi, askAboutPlan } from "@/app/studies/[id]/data/analyse-actions";

const ID = "11111111-1111-4111-8111-111111111111", KEY = "key-12345678";
const item = { objective_ref: "22222222-2222-4222-8222-222222222222", method: "prevalence_ratios", reason: "Common outcome.", check_first: "", outcome: "poor_vision", event: "", exposure: "", by: "", time: "", variables: [], factors: ["age", "sex"], adjusted: ["age", "sex"], tests: [] };
beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "x";
  Object.assign(t, { access: { ok: true }, asked: null, user: "", outcome: null, model: { message: "Plan.", items: [item] }, objectives: [{ ref: "22222222-2222-4222-8222-222222222222", objective_type: "secondary", description: "To determine the factors associated with visual impairment", display_order: 1 }] });
});

describe("analyseWithAi", () => {
  it("plans from the protocol's objectives, checks the plan and says what was sent", async () => {
    const r = await analyseWithAi(ID, ID, ID, {}, KEY);
    expect(r).toMatchObject({ ok: true, credits: 9, private: 2, plan: { proposals: [{ objectiveRef: "22222222-2222-4222-8222-222222222222", method: "prevalence_ratios", locked: false }], left: [] } });
    expect(t.asked!.feature).toBe("data_analyse");
    expect(r.ok && r.sent).toBe(t.user);
    expect(t.user).toContain("To determine the factors associated with visual impairment");
    expect(t.user).toContain("column poor_vision");
    expect(t.user).not.toMatch(/Okello|EYE-10/);
  });
  it("asks for an aim when the study has no objectives, and uses it when given", async () => {
    t.objectives = [];
    expect(await analyseWithAi(ID, ID, ID, {}, KEY)).toEqual({ ok: false, error: "Write your aim in one sentence first." });
    const r = await analyseWithAi(ID, ID, ID, { aim: "What is linked to poor vision in this survey?", outcome: "poor_vision" }, KEY);
    expect(r.ok).toBe(true);
    expect(t.user).toContain("AIM (no protocol; the researcher wrote): What is linked to poor vision in this survey?");
    expect(r.ok && r.plan.proposals[0].objectiveRef).toBeNull();
  });
  it("needs write access, a valid request and the AI feature", async () => {
    t.access = { ok: false, error: "No access." };
    expect(await analyseWithAi(ID, ID, ID, {}, KEY)).toEqual({ ok: false, error: "No access." });
    expect(await analyseWithAi("x", ID, ID, {}, KEY)).toEqual({ ok: false, error: "Invalid request." });
    t.access = { ok: true }; t.outcome = { ok: false, message: "Analyse with AI is part of the paid plans." };
    expect(await analyseWithAi(ID, ID, ID, {}, KEY)).toEqual({ ok: false, error: "Analyse with AI is part of the paid plans." });
  });
});

describe("askAboutPlan", () => {
  const plan = [{ objective: "Specific 1: factors", method: "Prevalence ratios", summary: "Visual impairment, with Age and Sex, adjusted for Age and Sex", reason: "Common outcome." }];
  it("answers from the plan on screen, and returns a change only as checked plan items, nothing run", async () => {
    t.model = { message: "Smoking was left out because the protocol names it as an exposure of another objective. Here it is added.", items: [{ ...item, factors: ["age", "sex", "diabetes"], adjusted: ["age", "sex", "diabetes"], adjust_rule: "pick" }], figures: [] };
    const r = await askAboutPlan(ID, ID, ID, { question: "Why not diabetes? Add it.", plan, turns: [{ q: "Why prevalence ratios?", a: "The outcome is common." }] }, KEY);
    if (!r.ok) throw new Error(r.error);
    expect(r.answer).toContain("Here it is added.");
    expect(r.changes).toEqual([expect.objectContaining({ method: "prevalence_ratios", params: expect.objectContaining({ factors: ["age", "sex", "diabetes"], adjusted: ["age", "sex", "diabetes"] }) })]);
    expect(r.credits).toBe(9);
    expect(t.asked!.feature).toBe("data_analyse");
    expect(t.user).toContain("CURRENT PLAN");
    expect(t.user).toContain("1. [Specific 1: factors] Prevalence ratios: Visual impairment, with Age and Sex, adjusted for Age and Sex. Reason given: Common outcome.");
    expect(t.user).toContain("RESEARCHER: Why prevalence ratios?");
    expect(t.user).toContain("QUESTION:");
    expect(t.user).not.toMatch(/Okello|EYE-10/);
  });
  it("leaves the plan alone when the answer changes nothing, and refuses an empty question", async () => {
    t.model = { message: "Sex is a confounder named in the protocol.", items: [], figures: [] };
    const r = await askAboutPlan(ID, ID, ID, { question: "Why sex?", plan, turns: [] }, KEY);
    expect(r).toMatchObject({ ok: true, changes: [], answer: "Sex is a confounder named in the protocol." });
    expect(await askAboutPlan(ID, ID, ID, { question: " ", plan, turns: [] }, KEY)).toEqual({ ok: false, error: "Invalid request." });
  });
});
