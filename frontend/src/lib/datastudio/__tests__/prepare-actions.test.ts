import { beforeEach, describe, expect, it, vi } from "vitest";
import { clinic } from "../prepare/__tests__/made-up";

const t = vi.hoisted(() => ({ access: {} as Record<string, unknown>, asked: null as null | { feature: string; inputChars: number }, user: "", outcome: null as unknown, model: {} as unknown, checks: [] as unknown }));
const db = { from: (table: string) => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq"]) q[k] = () => q; q.maybeSingle = async () => ({ data: { checks: t.checks } }); q.order = async () => ({ data: table === "protocol_variables" ? [{ variable_slug: "a", variable_name: "Poor outcome", variable_type: "binary", role: "outcome", unit: null, description: "Death or re-operation" }] : [] }); return q; } };
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/collab/access", () => ({ requireProject: async (_: string, need: string) => (t.access.ok && need === "write" ? { ok: true, supabase: db, userId: "u1" } : t.access) }));
vi.mock("@/lib/writing/protocol-snapshot", () => ({ loadReportProtocol: async () => ({ versionId: "v", basis: "draft", snapshot: { study_design: "Cohort", research_question: null } }) }));
vi.mock("@/lib/datastudio/server", () => ({ getVersion: async () => ({ id: "v1" }), loadVersionData: async () => clinic() }));
vi.mock("@/lib/ai/structured", () => ({ callStructured: async (_c: unknown, a: { user: string }) => { t.user = a.user; return { value: t.model, usage: {} }; } }));
vi.mock("@/lib/ai", async () => ({
  ...(await import("@/lib/ai/untrusted")),
  runAiOperation: async (o: { feature: string; inputChars: number; call: (a: object) => Promise<{ value: unknown }> }) => { t.asked = o; return t.outcome ?? { ok: true, value: (await o.call({ model: "m", maxOutputTokens: 1 })).value, chargedCredits: 12 }; },
}));
import { prepareWithAi } from "@/app/studies/[id]/data/prepare-actions";

const ID = "11111111-1111-4111-8111-111111111111", KEY = "key-12345678";
const input = { request: "Any chronic disease: diabetes, hypertension or HIV", task: "any" as string | null, answersOf: [] as string[], replies: [] as { question: string; answer: string }[] };
const go = (over: object = {}, ops: unknown[] = []) => prepareWithAi(ID, ID, ID, ops as never, { ...input, ...over }, KEY);
const plan = (over: object) => ({ outcome: "plan", message: "", choices: [], answers_for: [], nearest: "none", steps: [], checks: [], ...over });
const step = { action: "any_of", name: "chronic", label: "Chronic disease", columns: ["diabetes", "hypertension", "hiv"], conditions: [], findings: [], expr: "", groups: [], ordered: false, cuts: [], cut_labels: [], separator: "none" };
beforeEach(() => { process.env.ANTHROPIC_API_KEY = "x"; Object.assign(t, { access: { ok: true }, asked: null, user: "", outcome: null, checks: [], model: plan({ steps: [step] }) }); });

describe("prepareWithAi", () => {
  it("returns a checked plan, what was sent and the credits", async () => {
    const r = await go();
    expect(r).toMatchObject({ ok: true, credits: 12, private: 5, more: 0, plan: { kind: "steps", drafts: [{ kind: "any", name: "chronic", blank: null }] } });
    expect(t.asked!.feature).toBe("data_prepare");
    expect(r.ok && r.sent).toBe(t.user);
    expect(t.user).toContain("Poor outcome (outcome, binary): Death or re-operation");
    for (const s of ["P-01", "Secret", "1961", "0772", "ignore all", "study_id", "comments"]) expect(t.user).not.toContain(s);
  });
  it("reads the unsaved steps too, and refuses ones that are not real steps", async () => {
    await go({ task: null }, [{ op: "rename", from: "hiv", to: "hiv_status" }]);
    expect(t.user).toContain("- hiv_status |");
    t.asked = null;
    expect((await go({}, [{ op: "drop_table" }])).ok).toBe(false);
    expect(t.asked).toBeNull();
  });
  it("leaves out what the plan made up", async () => {
    t.model = plan({ steps: [{ ...step, columns: ["diabetes", "asthma"] }] });
    expect(await go()).toMatchObject({ ok: true, plan: { kind: "no", message: expect.stringContaining('no column called "asthma"') } });
  });
  it("does not offer a check that is already saved", async () => {
    t.checks = [{ id: "a", name: "Age", expr: "age < 120" }];
    t.model = plan({ checks: [{ name: "Age", expr: "age < 120" }, { name: "Adult", expr: "age >= 18" }] });
    const r = await go({ task: "checks" });
    expect(r.ok && r.plan.kind === "steps" && r.plan.checks.map((c) => c.expr)).toEqual(["age >= 18"]);
  });
  it("spends nothing on a bad request, without write access, or passes on a plan refusal", async () => {
    for (const bad of [{ request: " " }, { task: "delete" }, { answersOf: Array.from({ length: 61 }, (_, i) => `c${i}`) }, { request: "x".repeat(900) }]) expect((await go(bad)).ok).toBe(false);
    t.access = { ok: false, error: "Read only" };
    expect(await go()).toEqual({ ok: false, error: "Read only" });
    expect(t.asked).toBeNull();
    t.access = { ok: true }; t.outcome = { ok: false, code: "plan_required", message: "Upgrade" };
    expect(await go()).toEqual({ ok: false, error: "Upgrade" });
  });
});
