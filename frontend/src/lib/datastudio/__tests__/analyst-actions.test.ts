import { beforeEach, describe, expect, it, vi } from "vitest";

// The AI analyst's server actions with the database, the protocol and the AI call replaced by fakes.
const O1 = "aaaaaaaa-0000-4000-8000-000000000001", O2 = "aaaaaaaa-0000-4000-8000-000000000002";
const S = "bbbbbbbb-0000-4000-8000-000000000001";
const id = (n: number) => `cccccccc-0000-4000-8000-00000000000${n}`;
const result = (est: number) => ({ title: "Odds ratio", n: { used: 100, total: 100, excluded: 0 }, methodsText: "Logistic regression.", tables: [{ title: "Model", columns: ["Term", "OR"], rows: [["Age", est]] }], assumptions: [], warnings: [], charts: [] });
const rows = [
  { id: id(1), title: "A", result: result(1.234), version_id: "v", dataset_id: "d", status: "completed", objective_ref: O1, method: "logistic", config: { a: 1 }, created_at: "2026-12-01" },
  { id: id(2), title: "B", result: result(2.345), version_id: "v", dataset_id: "d", status: "completed", objective_ref: O2, method: "logistic", config: { a: 2 }, created_at: "2026-12-02" },
];
const calls: { feature: string; user: string }[] = [];
let reply = "The odds ratio was 1.234.";

vi.mock("@/lib/collab/access", () => ({
  requireProject: async () => ({ ok: true, userId: "u1", supabase: { from: () => {
    const q: Record<string, unknown> = {};
    let filter: { col: string; val: unknown } | null = null;
    q.select = () => q; q.order = () => q; q.limit = () => q;
    q.eq = (col: string, val: unknown) => { if (col === "id") filter = { col, val }; return q; };
    q.in = () => q;
    q.maybeSingle = async () => ({ data: rows.find((r) => r.id === filter?.val) ?? null });
    q.then = (ok: (v: unknown) => void) => ok({ data: rows });
    return q;
  } } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => { const q: Record<string, unknown> = {}; q.select = () => q; q.eq = () => q; q.single = async () => ({ data: { name: "Survey", version_no: 1, variables: [] } }); return q; } }) }));
vi.mock("@/lib/writing/protocol-snapshot", () => ({
  loadReportProtocol: async () => ({ snapshot: { study_design: "cross_sectional", research_question: "What is associated with X?", objectives: [{ objective_type: "secondary", description: "To find factors linked to X", ref: O1 }], analysis_plan: [{ objective_ref: O1, method: "Logistic regression", outcome: "x" }] } }),
}));
vi.mock("@/lib/ai", () => ({
  USER_MESSAGES: { provider_error: "failed" },
  runAiOperation: async (o: { feature: string; untrustedText: string; call: (c: unknown) => Promise<{ value: unknown }> }) => { calls.push({ feature: o.feature, user: o.untrustedText }); const r = await o.call({ model: "m", maxOutputTokens: 1 }); return { ok: true, value: r.value && typeof r.value === "object" ? r.value : reply, chargedCredits: 3 }; },
}));
const prompts = vi.hoisted(() => [] as { system: string; user: string }[]);
const chat = vi.hoisted(() => ({ suggestion: null as Record<string, unknown> | null, saved: [] as unknown[] }));
const NONE = { to: "", title: "", why: "", request: "", method: "", outcome: "", event: "", exposure: "", by: "", time: "", variables: [], factors: [], adjusted: [], tests: [], adjust_rule: "" };
vi.mock("@/lib/ai/structured", () => ({
  callText: vi.fn(async (_c: unknown, a: { system: string; user: string }) => { prompts.push(a); return { value: "", usage: {} }; }),
  callStructured: vi.fn(async (_c: unknown, a: { system: string; user: string }) => { prompts.push(a); return { value: { answer: reply, suggestion: { ...NONE, ...chat.suggestion } }, usage: {} }; }),
}));
vi.mock("@/lib/datastudio/log-server", () => ({
  loadLog: async () => ({ entries: [], text: '- Data step, version 2: Made vi = va_worse >= 3. Why: Asked in Prepare with AI: "visual impairment"' }),
  saveSuggestion: async (x: unknown) => { chat.saved.push(x); return "s1"; },
}));
vi.mock("@/lib/datastudio/server", async () => ({ getVersion: async () => ({ id: "v" }), loadVersionData: async () => (await import("../analyse/__tests__/made-up")).eyeSurvey() }));

beforeEach(() => { calls.length = 0; prompts.length = 0; chat.suggestion = null; chat.saved.length = 0; reply = "The odds ratio was 1.234."; process.env.ANTHROPIC_API_KEY = "test"; });

describe("AI analyst", () => {
  it("tells the AI the study design, question, objective and planned analysis", async () => {
    const { askAnalyst } = await import("@/app/studies/[id]/data/ai-actions");
    const r = await askAnalyst(S, id(1), "results", "", "k1");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.sent).toContain("Study design: cross_sectional");
    expect(r.data.sent).toContain("The objective this result answers: To find factors linked to X");
    expect(r.data.sent).toContain("Analysis planned in the protocol for this objective: Logistic regression");
    expect(r.data.untraced).toEqual([]);
    expect(r.data.analyses).toEqual([{ id: id(1), tables: 1 }]);
    expect(calls[0].feature).toBe("data_analyst");
  });
  it("uses the Deep row only when Deep is chosen", async () => {
    const { askAnalyst } = await import("@/app/studies/[id]/data/ai-actions");
    await askAnalyst(S, id(1), "interpret", "", "k2", "deep");
    expect(calls[0].feature).toBe("data_analyst_deep");
  });
  it("writes up only the results linked to the chosen objective", async () => {
    const { draftObjectiveResults } = await import("@/app/studies/[id]/data/ai-actions");
    const r = await draftObjectiveResults(S, O1, "k3");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.analyses.map((a) => a.id)).toEqual([id(1)]);
    expect(r.data.sent).toContain("1.234");
    expect(r.data.sent).not.toContain("2.345");
  });
  it("flags numbers that are not in the results, and the fix is checked again", async () => {
    reply = "The odds ratio was 9.876.";
    const { askAnalyst, fixFlaggedNumbers } = await import("@/app/studies/[id]/data/ai-actions");
    const r = await askAnalyst(S, id(1), "results", "", "k4");
    expect(r.ok && r.data.untraced).toEqual(["9.876"]);
    reply = "The odds ratio was 1.234.";
    const f = await fixFlaggedNumbers(S, [id(1)], null, "The odds ratio was 9.876.", "k5");
    expect(f.ok && f.data.untraced).toEqual([]);
  });
});

describe("a conversation about one result", () => {
  it("answers a question of the researcher's own with the earlier turns, and checks its numbers against the result", async () => {
    const { chatAboutResult } = await import("@/app/studies/[id]/data/ai-actions");
    reply = "The interval is wide because there were few events; the odds ratio was 1.234, and a model with 3.7 events per term would be smaller.";
    const r = await chatAboutResult(S, id(1), [{ q: "Explain", a: "The odds ratio was 1.234." }], "Why is the interval so wide?", "k9");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.task).toBe("ask");
    expect(r.data.untraced).toEqual(["3.7"]);
    expect(calls[0].feature).toBe("data_analyst");
    const { system, user } = prompts[0];
    expect(system).toContain("You cannot run analyses");
    expect(user).toContain("RESEARCHER: Explain\nYOU: The odds ratio was 1.234.");
    expect(user).toContain("QUESTION: Why is the interval so wide?");
    expect(user).toContain("TABLE: Model");
    // The earlier turns and the question are checked like any typed text.
    expect(calls[0].user).toContain("Why is the interval so wide?");
  });
  it("keeps only the newest turns and refuses an empty question", async () => {
    const { chatAboutResult } = await import("@/app/studies/[id]/data/ai-actions");
    const many = Array.from({ length: 9 }, (_, i) => ({ q: `Question ${i}`, a: `Answer ${i}` }));
    await chatAboutResult(S, id(1), many, "And now?", "k10");
    expect(prompts[0].user).not.toContain("Question 2\n");
    expect(prompts[0].user).toContain("RESEARCHER: Question 3");
    expect(await chatAboutResult(S, id(1), [], "   ", "k11")).toEqual({ ok: false, error: "Invalid request." });
  });
  it("reads the analysis log, and saves a checked suggestion for the step it is meant for", async () => {
    const { chatAboutResult } = await import("@/app/studies/[id]/data/ai-actions");
    chat.suggestion = { to: "analyse", title: "Prevalence ratios adjusted for diabetes, age and sex only", why: "Too few events for every factor.", method: "prevalence_ratios", outcome: "poor_vision", factors: ["diabetes", "age", "sex", "district"], adjusted: ["diabetes", "age", "sex"], adjust_rule: "pick" };
    const r = await chatAboutResult(S, id(1), [], "Why were all factors adjusted?", "k12");
    if (!r.ok) throw new Error(r.error);
    expect(r.data.sent).toContain("ANALYSIS LOG");
    expect(r.data.sent).toContain("Made vi = va_worse >= 3");
    expect(prompts[0].system).toContain("SUGGESTION:");
    expect(r.data.suggested).toEqual({ to: "analyse", title: "Prevalence ratios adjusted for diabetes, age and sex only", saved: true });
    expect(chat.saved).toEqual([expect.objectContaining({ to: "analyse", method: "prevalence_ratios", params: expect.objectContaining({ outcome: "poor_vision", adjustRule: "pick", adjusted: ["diabetes", "age", "sex"] }) })]);
  });
  it("drops a suggestion that could not run, and saves a request for Prepare as written", async () => {
    const { chatAboutResult } = await import("@/app/studies/[id]/data/ai-actions");
    chat.suggestion = { to: "analyse", title: "Use blood sugar", method: "prevalence_ratios", outcome: "poor_vision", factors: ["blood_sugar"] };
    const r = await chatAboutResult(S, id(1), [], "What else?", "k13");
    expect(r.ok && r.data.suggested).toBeFalsy();
    chat.suggestion = { to: "prepare", title: "Group district", why: "Mukono is small.", request: "Group district into urban and rural" };
    const r2 = await chatAboutResult(S, id(1), [], "What else?", "k14");
    expect(r2.ok && r2.data.suggested).toEqual({ to: "prepare", title: "Group district", saved: true });
    expect(chat.saved).toEqual([{ to: "prepare", title: "Group district", why: "Mukono is small.", request: "Group district into urban and rural" }]);
  });
});
