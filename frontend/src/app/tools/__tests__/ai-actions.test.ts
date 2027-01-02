import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultValues } from "@/lib/tools/draft";
import { getCalculator } from "@/lib/tools/registry";
import { recompute } from "@/lib/tools/recompute";

const state = vi.hoisted(() => ({
  profile: null as { id: string } | null,
  allowance: { limited: true, daily: 10, used: 0 } as Record<string, unknown>,
  ai: [] as { feature: string; user: string }[],
  aiValue: null as unknown,
  updates: [] as Record<string, unknown>[],
  methods: "" as string | null,
}));

vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: async () => state.profile }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({ data: state.allowance, error: null }) }) }));
vi.mock("@/lib/ai", async () => ({
  UNTRUSTED_SYSTEM_NOTICE: "", wrapUntrusted: (s: string) => s,
  runAiOperation: async (o: { feature: string; userId: string }) => { state.ai.push({ feature: o.feature, user: o.userId }); return { ok: true, value: state.aiValue, chargedCredits: 3, model: "m", eventId: "e" }; },
}));
vi.mock("@/lib/collab/access", () => ({ requireProject: async () => ({ ok: true, userId: "u1" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ order: () => ({ limit: () => ({ single: async () => ({ data: { id: "v1", statistical_methods: state.methods } }) }) }) }) }) }),
      update: (patch: Record<string, unknown>) => ({ eq: async () => { state.updates.push(patch); return { error: null }; } }),
    }),
  }),
}));

import { addJustificationToProtocol, explainResultWithAi, pickToolWithAi } from "@/app/tools/ai-actions";

const STUDY = "11111111-2222-4333-8444-555555555555";
const calc = getCalculator("sample-size-two-proportions")!;
const raw = defaultValues(calc.fields);

beforeEach(() => {
  state.profile = { id: "u1" }; state.allowance = { limited: true, daily: 10, used: 0 }; state.ai = []; state.updates = []; state.methods = "";
  process.env.ANTHROPIC_API_KEY = "test";
});

describe("AI on the Research Toolkit", () => {
  it("asks a signed-out visitor to sign in and runs nothing", async () => {
    state.profile = null;
    expect(await pickToolWithAi("compare two clinics on retinopathy", "key-12345678")).toMatchObject({ ok: false, signIn: true });
    expect(await explainResultWithAi(calc.slug, raw, "explain", "key-12345678")).toMatchObject({ ok: false, signIn: true });
    expect(state.ai).toEqual([]);
  });
  it("stops a Free account at its daily allowance before holding any credit", async () => {
    state.allowance = { limited: true, daily: 10, used: 10 };
    const r = await pickToolWithAi("compare two clinics on retinopathy", "key-12345678");
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toMatch(/today's 10 AI helps/);
    expect(state.ai).toEqual([]);
  });
  it("picks through the metered toolkit feature", async () => {
    state.aiValue = { kind: "none", reason: "r" };
    expect(await pickToolWithAi("compare two clinics on retinopathy", "key-12345678")).toMatchObject({ ok: true, credits: 3 });
    expect(state.ai).toEqual([{ feature: "toolkit_pick", user: "u1" }]);
  });
  it("writes only about results it can compute again, and a paragraph only for a sample size", async () => {
    expect(await explainResultWithAi("questionnaire-builder", defaultValues(getCalculator("questionnaire-builder")!.fields), "explain", "key-12345678")).toMatchObject({ ok: false });
    const or = getCalculator("odds-ratio-calculator")!;
    expect(await explainResultWithAi(or.slug, defaultValues(or.fields), "justify", "key-12345678")).toMatchObject({ ok: false });
    expect(await explainResultWithAi(calc.slug, { ...raw, p1: "7" }, "explain", "key-12345678")).toMatchObject({ ok: false });
    expect(state.ai).toEqual([]);
  });
});

describe("adding the paragraph to a protocol", () => {
  const r = recompute(calc.slug, raw);
  if ("error" in r) throw new Error(r.error);
  const total = r.result.rows!.find(([k]) => k === "Total")![1];
  it("appends it with the formula source from the calculator's own references", async () => {
    state.methods = "Existing text.";
    const res = await addJustificationToProtocol(STUDY, calc.slug, raw, `The study will need ${total} participants.`, [calc.references[0], "Made-up reference"]);
    expect(res).toMatchObject({ message: expect.stringContaining("Statistics"), href: `/studies/${STUDY}/protocol?step=statistics` });
    expect(state.updates).toEqual([{ statistical_methods: `Existing text.\n\nThe study will need ${total} participants.\n\nFormula source: ${calc.references[0]}` }]);
  });
  it("refuses a paragraph with a number the result does not hold, or an outside source", async () => {
    expect(await addJustificationToProtocol(STUDY, calc.slug, raw, "The study will need 4321 participants.", [])).toMatchObject({ error: expect.stringContaining("4321") });
    expect(await addJustificationToProtocol(STUDY, calc.slug, raw, "As Nakamura et al. showed, this is enough.", [])).toMatchObject({ error: expect.stringContaining("source") });
    expect(state.updates).toEqual([]);
  });
});
