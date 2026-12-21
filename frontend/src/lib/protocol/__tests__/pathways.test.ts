import { describe, expect, it } from "vitest";
import {
  DESIGN_PATHWAY, PATHWAYS, PATHWAY_IDS, STAGE_LABEL, STAGE_ORDER, cleanStageSettings, designPathway, effectiveStage, isPathwayId, isStageId,
  nextStage, resolvePathway, stageNextStep, stagePosition, stagePurpose, type PathwayId,
} from "../pathways";
import { STUDY_DESIGN_OPTIONS } from "../options";

const listed = STUDY_DESIGN_OPTIONS.flatMap((g) => g.options);

describe("pathway config", () => {
  it("gives every design in the design list a pathway", () => {
    const missing = listed.filter((d) => !Object.prototype.hasOwnProperty.call(DESIGN_PATHWAY, d));
    expect(missing).toEqual([]);
  });

  it("keeps stages in lifecycle order and starts every pathway at Research Project", () => {
    for (const id of PATHWAY_IDS) {
      const ids = PATHWAYS[id].stages.map((s) => s.id);
      expect(ids[0]).toBe("project");
      expect(ids).toEqual(STAGE_ORDER.filter((s) => ids.includes(s)));
      expect(PATHWAYS[id].id).toBe(id);
    }
  });

  it("labels the five stages with the user's names", () => {
    expect(STAGE_ORDER.map((s) => STAGE_LABEL[s])).toEqual([
      "Research Project", "Full protocol builder", "Research execution", "Dissertation builder", "Manuscript builder",
    ]);
  });

  it("only makes the protocol stage optional, and never the first or last stage", () => {
    for (const id of PATHWAY_IDS) {
      for (const s of PATHWAYS[id].stages) if (s.optional) expect(s.id).toBe("protocol");
    }
  });
});

describe("design to pathway", () => {
  const cases: Record<string, PathwayId> = {
    // The user's own routes
    "Analytical cross-sectional study": "full_study",
    "Prospective cohort study": "full_study",
    "Randomised controlled trial (parallel group)": "full_study",
    "Systematic review": "evidence_synthesis",
    "Case report": "direct_manuscript",
    "Narrative review": "direct_manuscript",
    "Secondary data analysis": "secondary_data",
    // Suggested routes
    "Case-control study": "full_study",
    "Stepped-wedge cluster randomised trial": "full_study",
    "Diagnostic accuracy study": "full_study",
    "Prognostic / prediction model development study": "full_study",
    "Phenomenological study": "full_study",
    "Embedded mixed-methods study": "full_study",
    "Validation study of a questionnaire / tool": "full_study",
    "Laboratory-based study": "full_study",
    "Systematic review and meta-analysis": "evidence_synthesis",
    "Scoping review": "evidence_synthesis",
    "Ecological study": "secondary_data",
    "Audit / service evaluation": "secondary_data",
    "Prediction model validation study": "secondary_data",
    "Economic evaluation (cost-effectiveness)": "secondary_data",
    "Case series": "secondary_data",
    "Retrospective record review": "secondary_data",
  };
  for (const [design, pathway] of Object.entries(cases)) {
    it(`${design} -> ${pathway}`, () => expect(designPathway(design)).toBe(pathway));
  }

  it("matches list designs regardless of case and spacing", () => {
    expect(designPathway("  case   REPORT ")).toBe("direct_manuscript");
  });

  it("routes typed-in designs by pattern, then by design family", () => {
    expect(designPathway("A narrative review of trachoma control")).toBe("direct_manuscript");
    expect(designPathway("Umbrella review")).toBe("evidence_synthesis");
    expect(designPathway("Retrospective chart review of ROP screening")).toBe("secondary_data");
    expect(designPathway("Hospital-based cross-sectional survey")).toBe("full_study");
    expect(designPathway("Single case study of a rare uveitis")).toBe("direct_manuscript");
    expect(designPathway("Something new")).toBe("full_study");
  });

  it("has no pathway without a design", () => {
    expect(designPathway(null)).toBeNull();
    expect(designPathway("   ")).toBeNull();
  });
});

describe("resolvePathway", () => {
  it("shows all five stages while a project has no design", () => {
    const r = resolvePathway({ studyDesign: null });
    expect(r.pathway).toBeNull();
    expect(r.stages).toEqual(STAGE_ORDER);
    expect(r.recWarning).toBe(false);
  });

  it("follows the design when no pathway is stored", () => {
    const r = resolvePathway({ studyDesign: "Analytical cross-sectional study", pathway: null });
    expect(r.pathway?.letter).toBe("A");
    expect(r.setByHand).toBe(false);
    expect(r.stages).toEqual(STAGE_ORDER);
    expect(r.recWarning).toBe(true);
    expect(r.report).toBe("dissertation");
  });

  it("goes straight to the manuscript for a case report, with the consent checkbox", () => {
    const r = resolvePathway({ studyDesign: "Case report" });
    expect(r.stages).toEqual(["project", "manuscript"]);
    expect(r.consentCheckbox).toBe(true);
    expect(r.recWarning).toBe(false);
  });

  it("asks no consent checkbox for a narrative review", () => {
    expect(resolvePathway({ studyDesign: "Narrative review" }).consentCheckbox).toBe(false);
  });

  it("keeps a stored pathway when the design changes", () => {
    const r = resolvePathway({ studyDesign: "Case report", pathway: "full_study" });
    expect(r.pathway?.id).toBe("full_study");
    expect(r.setByHand).toBe(true);
  });

  it("ignores an unknown stored pathway and follows the design", () => {
    const r = resolvePathway({ studyDesign: "Scoping review", pathway: "nonsense" });
    expect(r.pathway?.id).toBe("evidence_synthesis");
    expect(r.setByHand).toBe(false);
  });

  it("has no REC step on a systematic review, and lets the review protocol be switched off", () => {
    const on = resolvePathway({ studyDesign: "Systematic review" });
    expect(on.recWarning).toBe(false);
    expect(on.report).toBe("review_report");
    expect(on.stages).toContain("protocol");
    const off = resolvePathway({ studyDesign: "Systematic review", stageSettings: { protocol: false } });
    expect(off.stages).toEqual(["project", "execution", "dissertation", "manuscript"]);
    expect(off.hiddenStages).toEqual(["protocol"]);
  });

  it("keeps the REC warning on by default for secondary data, and lets it be switched off", () => {
    expect(resolvePathway({ studyDesign: "Secondary data analysis" }).recWarning).toBe(true);
    expect(resolvePathway({ studyDesign: "Secondary data analysis", stageSettings: { recWarning: false } }).recWarning).toBe(false);
    expect(resolvePathway({ studyDesign: "Secondary data analysis" }).report).toBe("study_report");
  });

  it("never switches off a required stage or the full study's REC warning", () => {
    const r = resolvePathway({ studyDesign: "Prospective cohort study", stageSettings: { protocol: false, recWarning: false } });
    expect(r.stages).toEqual(STAGE_ORDER);
    expect(r.recWarning).toBe(true);
  });
});

describe("helpers", () => {
  it("cleans stage settings", () => {
    expect(cleanStageSettings(null)).toEqual({});
    expect(cleanStageSettings([true])).toEqual({});
    expect(cleanStageSettings({ protocol: "no", recWarning: false, other: true })).toEqual({ recWarning: false });
  });

  it("checks ids", () => {
    expect(isPathwayId("secondary_data")).toBe(true);
    expect(isPathwayId("toString")).toBe(false);
    expect(isStageId("execution")).toBe(true);
    expect(isStageId("writing")).toBe(false);
  });

  it("gives the stage position and the next stage", () => {
    const stages = resolvePathway({ studyDesign: "Case report" }).stages;
    expect(stagePosition(stages, "manuscript")).toEqual({ index: 2, total: 2 });
    expect(stagePosition(stages, "protocol")).toBeNull();
    expect(nextStage(stages, "project")).toBe("manuscript");
    expect(nextStage(stages, "manuscript")).toBeNull();
  });

  it("names what a stage is for on its pathway", () => {
    expect(stagePurpose(PATHWAYS.evidence_synthesis, "protocol")).toBe("Review protocol");
    expect(stagePurpose(PATHWAYS.secondary_data, "dissertation")).toBe("Study report");
    expect(stagePurpose(PATHWAYS.full_study, "protocol")).toBeNull();
    expect(stagePurpose(null, "protocol")).toBeNull();
  });
});

describe("project stage", () => {
  const caseReport = resolvePathway({ studyDesign: "Case report" }).stages;
  const review = resolvePathway({ studyDesign: "Systematic review", stageSettings: { protocol: false } }).stages;

  it("keeps a stored stage that is on the path", () => {
    expect(effectiveStage("execution", STAGE_ORDER)).toBe("execution");
    expect(effectiveStage("project", caseReport)).toBe("project");
  });

  it("moves a stage that is off the path on to the next stage that is on it", () => {
    expect(effectiveStage("protocol", caseReport)).toBe("manuscript");
    expect(effectiveStage("protocol", review)).toBe("execution");
  });

  it("treats a missing or unknown stage as the first stage", () => {
    expect(effectiveStage(null, STAGE_ORDER)).toBe("project");
    expect(effectiveStage("writing", STAGE_ORDER)).toBe("project");
  });

  it("has a next step for every stage on every pathway", () => {
    for (const id of [null, ...PATHWAY_IDS]) {
      for (const s of STAGE_ORDER) expect(stageNextStep(s, id ? PATHWAYS[id] : null).length).toBeGreaterThan(10);
    }
    expect(stageNextStep("dissertation", PATHWAYS.evidence_synthesis)).toMatch(/review report/);
  });

  it("never points to a supervisor, since many researchers have none on ToProt", () => {
    for (const id of [null, ...PATHWAY_IDS]) {
      for (const s of STAGE_ORDER) expect(stageNextStep(s, id ? PATHWAYS[id] : null)).not.toMatch(/supervisor/i);
    }
  });
});
