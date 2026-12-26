import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QualitySnapshot } from "../quality";
import { frameworkFromAi, type FrameworkVariable } from "../framework";

// AI help in the conceptual framework builder, with the sign-in and the AI call replaced by fakes.

const calls: { feature: string; untrusted: string }[] = [];
let value: unknown = null;

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/ai/structured", () => ({ callStructured: vi.fn() }));
vi.mock("@/lib/ai", () => ({
  USER_MESSAGES: { unauthenticated: "Sign in" },
  UNTRUSTED_SYSTEM_NOTICE: "",
  wrapUntrusted: (s: string) => s,
  runAiOperation: async (o: { feature: string; untrustedText: string }) => {
    calls.push({ feature: o.feature, untrusted: o.untrustedText });
    return { ok: true, value, chargedCredits: 2 };
  },
}));

const vars: FrameworkVariable[] = [
  { variable_slug: "age", variable_name: "Age", role: "exposure" },
  { variable_slug: "sex", variable_name: "Sex", role: "exposure" },
  { variable_slug: "htn", variable_name: "Hypertension", role: "covariate" },
  { variable_slug: "dry", variable_name: "Dry eye disease", role: "outcome" },
  { variable_slug: "cat", variable_name: "Cataract", role: "outcome" },
  { variable_slug: "id", variable_name: "Participant ID", role: "identifier" },
];
const draft = {
  boxes: [
    { heading: "Sociodemographic factors", group: "independent", variables: ["age", "sex", "made_up"] },
    { heading: "", group: "confounder", variables: ["htn"] },
    { heading: "Ocular outcomes", group: "dependent", variables: ["dry", "cat", "age"] },
    { heading: "Nonsense", group: "elsewhere", variables: ["id"] },
  ],
  arrows: [{ from: 0, to: 2 }, { from: 1, to: 2 }, { from: 1, to: 0 }, { from: 0, to: 2 }, { from: 3, to: 2 }, { from: 9, to: 2 }],
  notes: ["Hypertension may also affect age-related findings."],
};
const snap = { study_title: "Ocular manifestations in COPD", study_design: "Cross-sectional study", objectives: [], variables: [], inclusion_criteria: [], exclusion_criteria: [] } as unknown as QualitySnapshot;

beforeEach(() => { calls.length = 0; value = draft; process.env.ANTHROPIC_API_KEY = "test"; });

describe("frameworkFromAi", () => {
  it("keeps known variables once, known columns and arrows between real boxes", () => {
    const fw = frameworkFromAi(draft, vars);
    expect(fw.boxes.map((b) => [b.label, b.group, b.items?.map((i) => i.variable) ?? b.variable])).toEqual([
      ["Sociodemographic factors", "independent", ["age", "sex"]],
      ["Hypertension", "confounder", "htn"],
      ["Ocular outcomes", "dependent", ["dry", "cat"]],
    ]);
    // Arrows from a confounder box are dashed.
    expect(fw.arrows).toEqual([{ from: "ai_0", to: "ai_2" }, { from: "ai_1", to: "ai_2", dashed: true }, { from: "ai_1", to: "ai_0", dashed: true }]);
  });
});

describe("suggestFramework and checkFramework", () => {
  it("sends the variables with their roles and returns a usable framework, leaving the identifier out", async () => {
    const { suggestFramework } = await import("../framework-ai");
    const r = await suggestFramework(snap, vars, { independent: "Independent variables", confounder: "Confounding variables", dependent: "Dependent variable", consequence: "Consequences (not measured)" }, "k1", "deep");
    expect(calls[0].feature).toBe("protocol_review_deep");
    expect(calls[0].untrusted).toContain('slug "htn": Hypertension (role: covariate)');
    expect(calls[0].untrusted).not.toContain("Participant ID");
    expect(r.framework?.boxes).toHaveLength(3);
    expect(r).toMatchObject({ notes: ["Hypertension may also affect age-related findings."], unplaced: [] });
  });
  it("asks for roles first, and charges nothing", async () => {
    const { suggestFramework } = await import("../framework-ai");
    const r = await suggestFramework(snap, [vars[5]], { independent: "", confounder: "", dependent: "", consequence: "" }, "k2");
    expect(r).toHaveProperty("error");
    expect(calls).toHaveLength(0);
  });
  it("checks the framework as drawn, on the Standard row by default", async () => {
    value = { findings: [{ issue: "Smoking is in objective 2 but not in the framework.", fix: "Add a smoking box." }] };
    const { checkFramework } = await import("../framework-ai");
    const r = await checkFramework(snap, frameworkFromAi(draft, vars), vars, "k3");
    expect(calls[0].feature).toBe("protocol_review");
    expect(calls[0].untrusted).toContain("Sociodemographic factors (Age, Sex)");
    expect(r.items).toEqual([{ issue: "Smoking is in objective 2 but not in the framework.", fix: "Add a smoking box." }]);
  });
});
