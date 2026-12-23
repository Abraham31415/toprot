import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QualitySnapshot } from "../quality";
import { DESIGN_FIELDS, FAMILY_FIELDS } from "../design-details";
import { REPORTING_GUIDELINE, designAiMode, designFieldTask, guidelineFor } from "../design-ai-spec";

// AI help on the design-specific methods fields, with the sign-in and the AI call replaced by fakes.

const calls: { feature: string; untrusted: string }[] = [];
let value: unknown = { options: ["Consecutive patients are approached at the clinic."] };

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

function snap(over: Partial<QualitySnapshot> = {}): QualitySnapshot {
  return {
    study_title: "Ocular manifestations among patients with COPD", study_design: "Cross-sectional study", research_question: "",
    objectives: [{ objective_type: "primary", description: "To determine the prevalence of ocular manifestations" }],
    target_population: "", setting: "", inclusion_criteria: [], exclusion_criteria: [], variables: [], statistical_methods: "",
    primary_analysis: "", significance_level: null, sample_size_inputs: null, calculated_sample_size: 348, current_enrollment: null,
    data_collection_methods: "", data_sources: "", data_management_plan: "", ethical_approval_body: "", consent_process: "",
    design_details: {},
    sites: [{ name: "Mulago Hospital", country: "UG", sample_size: 200 }, { name: "Lung Institute", country: "UG", sample_size: 148 }],
    ...over,
  };
}

beforeEach(() => { calls.length = 0; value = { options: ["Consecutive patients are approached at the clinic."] }; process.env.ANTHROPIC_API_KEY = "test"; });

describe("what the AI does on each methods field", () => {
  it("covers every design field of every design", () => {
    for (const keys of Object.values(FAMILY_FIELDS)) for (const k of keys) {
      const t = designFieldTask(k, "some notes");
      expect("task" in t, k).toBe(true);
    }
  });
  it("picks for pick-lists, drafts a search for reviews and only tidies case report facts", () => {
    expect(designAiMode(DESIGN_FIELDS.sampling_technique)).toBe("pick");
    expect(designAiMode(DESIGN_FIELDS.search_strategy)).toBe("search");
    expect(designAiMode(DESIGN_FIELDS.clinical_findings)).toBe("tidy");
    expect(designAiMode(DESIGN_FIELDS.publication_consent)).toBe("draft");
    expect(designAiMode(DESIGN_FIELDS.recruitment_procedure)).toBe("draft");
  });
  it("won't draft a case report fact from nothing", () => {
    expect(designFieldTask("clinical_findings", "  ")).toHaveProperty("error");
    const t = designFieldTask("clinical_findings", "VA 6/60 OD");
    expect("task" in t && t.task).toContain("do not add");
  });
  it("lists the options for a pick-list field", () => {
    const t = designFieldTask("sampling_technique", "");
    expect("task" in t && t.task).toContain("Consecutive sampling");
  });
  it("checks each design against its reporting guideline", () => {
    expect(guidelineFor("Cross-sectional study")).toBe("STROBE");
    expect(guidelineFor("Randomised controlled trial")).toBe("SPIRIT");
    expect(guidelineFor("Systematic review")).toBe("PRISMA-P");
    expect(guidelineFor("Case report")).toBe("CARE");
    expect(REPORTING_GUIDELINE.narrative_review).toBeNull();
  });
});

describe("suggestDesignField", () => {
  it("sends the protocol with every site and its planned participants", async () => {
    const { suggestDesignField } = await import("../design-ai");
    const r = await suggestDesignField("recruitment_procedure", snap(), "k1");
    expect(r).toEqual({ kind: "text", options: ["Consecutive patients are approached at the clinic."] });
    expect(calls[0].feature).toBe("protocol_suggest");
    expect(calls[0].untrusted).toContain("Mulago Hospital (Uganda): 200 planned participants");
    expect(calls[0].untrusted).toContain("Lung Institute (Uganda): 148 planned participants");
  });
  it("returns a choice and its reason for a pick-list field", async () => {
    value = { choice: " Consecutive sampling ", reason: "Patients attend clinic in a steady stream." };
    const { suggestDesignField } = await import("../design-ai");
    expect(await suggestDesignField("sampling_technique", snap(), "k2")).toEqual({ kind: "pick", choice: "Consecutive sampling", reason: "Patients attend clinic in a steady stream." });
  });
  it("sends the field's current text so a tidy keeps the author's facts", async () => {
    const { suggestDesignField } = await import("../design-ai");
    await suggestDesignField("clinical_findings", snap({ study_design: "Case report", design_details: { clinical_findings: "VA 6/60 OD" } }), "k3");
    expect(calls[0].untrusted).toContain("Current text of this field:\nVA 6/60 OD");
  });
  it("charges nothing when a case report field is empty, or the field is not in the design", async () => {
    const { suggestDesignField } = await import("../design-ai");
    expect(await suggestDesignField("clinical_findings", snap({ study_design: "Case report" }), "k4")).toHaveProperty("error");
    expect(await suggestDesignField("sequence_generation", snap(), "k5")).toHaveProperty("error");
    expect(calls).toHaveLength(0);
  });
});

describe("checkDesignSection", () => {
  it("uses the review's Deep row only when Deep is chosen, and keeps only fields of this design", async () => {
    value = { findings: [
      { field: "outcome_definition", issue: "The case definition names no examination.", fix: "Name the slit lamp and fundus examination." },
      { field: "sequence_generation", issue: "Not a field here.", fix: "x" },
    ] };
    const { checkDesignSection } = await import("../design-ai");
    const r = await checkDesignSection(snap({ design_details: { outcome_definition: "Any eye finding" } }), "k6", "deep");
    expect(calls[0].feature).toBe("protocol_review_deep");
    expect(r.items?.[0]).toMatchObject({ field: "outcome_definition", label: "Outcome definition" });
    expect(r.items?.[1]).toMatchObject({ field: null, label: null });
    expect(r).toHaveProperty("guideline", "STROBE");
  });
  it("asks for some writing first, and charges nothing", async () => {
    const { checkDesignSection } = await import("../design-ai");
    expect(await checkDesignSection(snap(), "k7")).toHaveProperty("error");
    expect(calls).toHaveLength(0);
  });
});
