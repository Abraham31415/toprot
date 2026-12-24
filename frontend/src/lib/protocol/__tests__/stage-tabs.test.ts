import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PATHWAY_IDS, STAGE_ORDER, resolvePathway, type PathwayId } from "../pathways";
import { TAB_SLUGS, stageHref, stageOfTab, stageTabs, tabHref, toolTabs } from "../stage-tabs";

const pathways: (PathwayId | null)[] = [null, ...PATHWAY_IDS];
const studyRoutes = path.resolve(__dirname, "../../../app/studies/[id]");

describe("stage tabs", () => {
  it("gives every old project tab a stage, so no page loses its place", () => {
    const placed = new Set(STAGE_ORDER.flatMap((s) => stageTabs(s, null).map((t) => t.slug)));
    expect(TAB_SLUGS.filter((t) => !placed.has(t))).toEqual([]);
  });

  it("only links to project pages that exist", () => {
    for (const slug of TAB_SLUGS) {
      const file = slug === "overview" ? path.join(studyRoutes, "page.tsx") : path.join(studyRoutes, slug, "page.tsx");
      expect(existsSync(file), slug).toBe(true);
    }
  });

  it("gives every stage of every pathway at least one tab, with no repeats in a row", () => {
    for (const p of pathways) {
      for (const s of STAGE_ORDER) {
        const slugs = stageTabs(s, p).map((t) => t.slug);
        expect(slugs.length).toBeGreaterThan(0);
        expect(new Set(slugs).size).toBe(slugs.length);
      }
    }
  });

  it("ends the protocol builder with Review, without making a supervisor sound required", () => {
    for (const p of pathways) expect(stageTabs("protocol", p).at(-1)?.label).toBe("Review");
  });

  it("keeps every tab reachable on every pathway, through a stage or the tools button", () => {
    for (const p of PATHWAY_IDS) {
      const { stages } = resolvePathway({ studyDesign: null, pathway: p });
      for (const tab of TAB_SLUGS) expect(stageOfTab(tab, stages, p).stage).toBeTruthy();
    }
  });

  it("offers References, Documents and Discussion from the tools button", () => {
    expect(toolTabs().map((t) => t.slug)).toEqual(["references", "documents", "discussion"]);
  });
});

describe("stage of a tab", () => {
  const full = resolvePathway({ studyDesign: "Analytical cross-sectional study" });
  const review = resolvePathway({ studyDesign: "Systematic review" });
  const caseReport = resolvePathway({ studyDesign: "Case report" });

  it("places the full study's tabs in their stages", () => {
    expect(stageOfTab("protocol", full.stages, "full_study")).toEqual({ stage: "protocol", onPath: true });
    expect(stageOfTab("data", full.stages, "full_study")).toEqual({ stage: "execution", onPath: true });
    expect(stageOfTab("deviation-report", full.stages, "full_study")).toEqual({ stage: "dissertation", onPath: true });
    expect(stageOfTab("package", full.stages, "full_study")).toEqual({ stage: "manuscript", onPath: true });
    expect(stageOfTab("milestones", full.stages, "full_study")).toEqual({ stage: "project", onPath: true });
    expect(stageOfTab("writing", full.stages, "full_study").stage).toBe("dissertation");
  });

  it("puts screening and evidence in Research execution for a systematic review", () => {
    expect(stageOfTab("screening", review.stages, "evidence_synthesis").stage).toBe("execution");
    expect(stageOfTab("extraction", review.stages, "evidence_synthesis")).toEqual({ stage: "execution", onPath: true });
    expect(stageTabs("execution", "evidence_synthesis").map((t) => t.slug).slice(0, 3)).toEqual(["screening", "extraction", "risk-of-bias"]);
    expect(stageOfTab("risk-of-bias", review.stages, "evidence_synthesis")).toEqual({ stage: "execution", onPath: true });
    expect(stageOfTab("evidence", review.stages, "evidence_synthesis").stage).toBe("execution");
    expect(stageOfTab("screening", full.stages, "full_study").stage).toBe("protocol");
  });

  it("keeps writing, references and evidence under the Manuscript builder for a case report", () => {
    expect(stageOfTab("writing", caseReport.stages, "direct_manuscript")).toEqual({ stage: "manuscript", onPath: true });
    expect(stageOfTab("references", caseReport.stages, "direct_manuscript")).toEqual({ stage: "manuscript", onPath: true });
    expect(stageOfTab("evidence", caseReport.stages, "direct_manuscript")).toEqual({ stage: "manuscript", onPath: true });
  });

  it("still opens an old link outside the path, and says so", () => {
    expect(stageOfTab("data", caseReport.stages, "direct_manuscript")).toEqual({ stage: "execution", onPath: false });
    expect(stageOfTab("protocol", caseReport.stages, "direct_manuscript")).toEqual({ stage: "protocol", onPath: false });
  });

  it("links a stage to its first tab", () => {
    expect(stageHref("s1", "protocol", "full_study")).toBe("/studies/s1/protocol");
    expect(stageHref("s1", "execution", "evidence_synthesis")).toBe("/studies/s1/screening");
    expect(stageHref("s1", "project", null)).toBe("/studies/s1");
    expect(tabHref("s1", "overview")).toBe("/studies/s1");
    expect(tabHref("s1", "data")).toBe("/studies/s1/data");
  });
});
