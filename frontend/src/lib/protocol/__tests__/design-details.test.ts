import { describe, expect, it } from "vitest";
import {
  DESIGN_FIELDS, DESIGN_TOPICS, FAMILY_FIELDS, cleanDesignDetails, designDetailLines, designFamily, fieldsForDesign, hiddenAnswers,
  needsSampleSizeCalculation, topicAnswers, type DesignFamily,
} from "../design-details";
import { STUDY_DESIGN_OPTIONS } from "../options";
import { computeCompletion } from "../completion";
import { hiddenSections, sectionLabelFor, visibleSections } from "../quality";
import { buildInitialSnapshot } from "../quality";
import type { ProtocolVersionRow } from "../types";

describe("design families", () => {
  it("sorts every listed study design into a family", () => {
    const expected: Record<string, DesignFamily> = {
      "Descriptive cross-sectional study": "cross_sectional",
      "Analytical cross-sectional study": "cross_sectional",
      "Case report": "case_report",
      "Case series": "cross_sectional",
      "Prospective cohort study": "cohort",
      "Case-control study": "case_control",
      "Nested case-control study": "case_control",
      "Case-cohort study": "cohort",
      "Randomised controlled trial (parallel group)": "trial",
      "Quasi-experimental study (non-randomised controlled)": "trial",
      "Before-and-after (pre-post) study": "trial",
      "Diagnostic accuracy study": "diagnostic",
      "Prognostic / prediction model development study": "cohort",
      "Phenomenological study": "qualitative",
      "Convergent parallel mixed-methods study": "mixed_methods",
      "Systematic review and meta-analysis": "systematic_review",
      "Scoping review": "systematic_review",
      "Laboratory-based study": "general",
    };
    for (const [design, fam] of Object.entries(expected)) expect(designFamily(design), design).toBe(fam);
    for (const g of STUDY_DESIGN_OPTIONS) for (const o of g.options) expect(designFamily(o), o).not.toBeNull();
    expect(designFamily("")).toBeNull();
    expect(designFamily("  ")).toBeNull();
    expect(designFamily("my own cross sectional survey")).toBe("cross_sectional");
  });

  it("only lists fields and topics that exist", () => {
    const topics = new Set(DESIGN_TOPICS.map((t) => t.id));
    for (const [fam, keys] of Object.entries(FAMILY_FIELDS)) {
      expect(new Set(keys).size, fam).toBe(keys.length);
      for (const k of keys) expect(DESIGN_FIELDS[k], `${fam}: ${k}`).toBeDefined();
    }
    for (const f of Object.values(DESIGN_FIELDS)) expect(topics.has(f.topic), f.key).toBe(true);
  });

  it("shows the fields a design needs", () => {
    expect(fieldsForDesign("Randomised controlled trial (parallel group)").map((f) => f.key)).toEqual(expect.arrayContaining(["intervention", "comparator", "sequence_generation", "allocation_concealment", "blinding"]));
    expect(fieldsForDesign("Descriptive cross-sectional study").map((f) => f.key)).not.toContain("intervention");
    expect(fieldsForDesign("Diagnostic accuracy study").map((f) => f.key)).toEqual(expect.arrayContaining(["index_test", "reference_standard"]));
    expect(fieldsForDesign(null)).toEqual([]);
  });

  it("asks for a sample size calculation only where it belongs", () => {
    expect(needsSampleSizeCalculation("Descriptive cross-sectional study")).toBe(true);
    expect(needsSampleSizeCalculation("Phenomenological study")).toBe(false);
    expect(needsSampleSizeCalculation("Case report")).toBe(false);
    expect(needsSampleSizeCalculation("")).toBe(true);
  });
});

describe("stored answers", () => {
  it("keeps only known keys with text", () => {
    expect(cleanDesignDetails({ intervention: "Atropine", comparator: "  ", nonsense: "x", blinding: 3 })).toEqual({ intervention: "Atropine" });
    expect(cleanDesignDetails(null)).toEqual({});
    expect(cleanDesignDetails(["intervention"])).toEqual({});
    expect(cleanDesignDetails("intervention")).toEqual({});
  });

  it("keeps answers from another design hidden, not deleted", () => {
    const details = { intervention: "Atropine", sampling_technique: "Consecutive sampling" };
    expect(hiddenAnswers("Descriptive cross-sectional study", details).map((f) => f.key)).toEqual(["intervention"]);
    expect(topicAnswers("intervention", "Descriptive cross-sectional study", details)).toEqual([]);
    expect(topicAnswers("sampling", "Descriptive cross-sectional study", details).map((a) => a.value)).toEqual(["Consecutive sampling"]);
  });

  it("gives the AI the current design's answers only", () => {
    const lines = designDetailLines("Case report", { case_reason: "Rare", intervention: "Atropine" });
    expect(lines[0]).toBe("Design details:");
    expect(lines.join("\n")).toContain("Why this case is worth reporting: Rare");
    expect(lines.join("\n")).not.toContain("Atropine");
    expect(designDetailLines("", { case_reason: "Rare" })).toEqual([]);
  });
});

describe("completion follows the design", () => {
  const row = (over: Partial<ProtocolVersionRow>) => ({ study_title: "T", study_design: "", inclusion_criteria: [], exclusion_criteria: [], design_details: {}, ...over }) as unknown as ProtocolVersionRow;
  const section = (r: ProtocolVersionRow, key: string) => computeCompletion(buildInitialSnapshot(r, [], [])).sections.find((s) => s.key === key)!;

  it("asks for a design first, then for that design's required fields", () => {
    expect(section(row({}), "design").missing).toEqual(["a study design (chosen in Study identity)"]);
    const cs = section(row({ study_design: "Descriptive cross-sectional study", design_details: { sampling_technique: "Consecutive sampling" } }), "design");
    expect(cs.total).toBe(2);
    expect(cs.missing).toEqual(["outcome definition"]);
  });

  it("does not require a calculated sample size for a qualitative study", () => {
    // A qualitative study has no Sample size section at all.
    expect(computeCompletion(buildInitialSnapshot(row({ study_design: "Phenomenological study" }), [], [])).sections.some((s) => s.key === "sample_size")).toBe(false);
    expect(section(row({ study_design: "Prospective cohort study" }), "sample_size").complete).toBe(false);
  });
});

describe("sections follow the design", () => {
  it("shows a case report only the sections it uses, with case names", () => {
    expect(visibleSections("Case report")).toEqual(["identity", "design", "ethics"]);
    expect(hiddenSections("Case report")).toEqual(["background", "objectives", "population", "variables", "statistics", "sample_size", "data_collection"]);
    expect(sectionLabelFor("design", "Case report")).toBe("Case details");
    expect(sectionLabelFor("design", "Descriptive cross-sectional study")).toBe("Design details");
  });

  it("shows every section for a cross-sectional study, and all of them before a design is chosen", () => {
    expect(visibleSections("Descriptive cross-sectional study")).toHaveLength(10);
    expect(visibleSections("")).toHaveLength(10);
    expect(visibleSections("Phenomenological study")).not.toContain("statistics");
    expect(visibleSections("Scoping review")).not.toContain("sample_size");
  });

  it("counts only a case report's own sections towards completion", () => {
    const r = { study_title: "1 year old with aggressive ROP in Mulago", study_design: "Case report", inclusion_criteria: [], exclusion_criteria: [], design_details: {} } as unknown as ProtocolVersionRow;
    const c = computeCompletion(buildInitialSnapshot(r, [], []));
    expect(c.sections.map((s) => s.key)).toEqual(["identity", "design", "ethics"]);
    expect(c.sections.find((s) => s.key === "design")!.missing).toEqual([
      "why this case is worth reporting", "patient information", "clinical findings", "diagnostic assessment", "consent for publication",
    ]);
    expect(c.completeSections).toBe(1);
  });
});

describe("narrative reviews and secondary data designs", () => {
  it("gives a narrative review its own family, apart from systematic reviews", () => {
    expect(designFamily("Narrative review")).toBe("narrative_review");
    expect(designFamily("An integrative literature review")).toBe("narrative_review");
    expect(designFamily("Systematic review")).toBe("systematic_review");
    expect(designFamily("Narrative inquiry")).toBe("qualitative");
  });

  it("shows a narrative review no review protocol fields, keeping any already filled", () => {
    expect(fieldsForDesign("Narrative review")).toEqual([]);
    expect(hiddenAnswers("Narrative review", { search_strategy: "PubMed, 2015 to 2025" }).map((f) => f.key)).toEqual(["search_strategy"]);
    expect(needsSampleSizeCalculation("Narrative review")).toBe(false);
    expect(hiddenSections("Narrative review")).toEqual(expect.arrayContaining(["variables", "statistics", "sample_size", "data_collection"]));
  });

  it("lists secondary data analysis and retrospective record review", () => {
    const listed = STUDY_DESIGN_OPTIONS.flatMap((g) => g.options);
    expect(listed).toEqual(expect.arrayContaining(["Secondary data analysis", "Retrospective record review"]));
    expect(designFamily("Secondary data analysis")).toBe("general");
  });
});
