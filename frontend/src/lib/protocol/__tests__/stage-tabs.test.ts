import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PATHWAY_IDS, STAGE_ORDER, resolvePathway, type PathwayId } from "../pathways";
import { TAB_SLUGS, shownStage, stageHref, stageOfTab, stageTabHref, stageTabs, tabHref, toolTabs, type TabSlug } from "../stage-tabs";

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
    // GRADE comes after the meta-analysis it rates.
    expect(stageTabs("execution", "evidence_synthesis").map((t) => t.slug).slice(-2)).toEqual(["certainty", "deviations"]);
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
    expect(stageHref("s1", "dissertation", "full_study")).toBe("/studies/s1/writing");
    expect(stageHref("s1", "manuscript", "full_study")).toBe("/studies/s1/writing?stage=manuscript");
    expect(stageHref("s1", "manuscript", "direct_manuscript")).toBe("/studies/s1/writing");
    expect(tabHref("s1", "overview")).toBe("/studies/s1");
    expect(tabHref("s1", "data")).toBe("/studies/s1/data");
  });
});

describe("opening a stage from the overview", () => {
  // What a stage link opens: the tab in its path, and the stage named in its query, as the page reads them.
  const open = (href: string) => {
    const url = new URL(href, "https://x.test");
    const slug = (url.pathname.split("/")[3] ?? "overview") as TabSlug;
    return { slug, stage: url.searchParams.get("stage") };
  };
  const designs = [null, "Analytical cross-sectional study", "Prospective cohort study", "Randomised controlled trial (parallel group)", "Systematic review", "Secondary data analysis", "Case report", "Narrative review"];

  it("covers every pathway", () => {
    expect(new Set(designs.map((d) => resolvePathway({ studyDesign: d }).pathway?.id ?? null))).toEqual(new Set([null, ...PATHWAY_IDS]));
  });

  it("lands on a page whose highlighted stage is the stage that was opened, on every pathway", () => {
    for (const design of designs) {
      const { stages, pathway } = resolvePathway({ studyDesign: design });
      const id = pathway?.id ?? null;
      for (const s of stages) {
        const { slug, stage } = open(stageHref("s1", s, id));
        expect(shownStage(slug, stage, stages, id), `${design} > ${s}`).toEqual({ stage: s, onPath: true });
      }
    }
  });

  it("keeps the stage when moving along its own tab row", () => {
    for (const design of designs) {
      const { stages, pathway } = resolvePathway({ studyDesign: design });
      const id = pathway?.id ?? null;
      for (const s of stages) {
        for (const t of stageTabs(s, id)) {
          const { slug, stage } = open(stageTabHref("s1", t.slug, s, id));
          expect(shownStage(slug, stage, stages, id).stage, `${design} > ${s} > ${t.slug}`).toBe(s);
        }
      }
    }
  });

  it("gives the Manuscript builder its own tabs, with Checklists and Publication package, on every path", () => {
    for (const design of designs) {
      const { stages, pathway } = resolvePathway({ studyDesign: design });
      const id = pathway?.id ?? null;
      expect(stages).toContain("manuscript");
      const { slug, stage } = open(stageHref("s1", "manuscript", id));
      const shown = shownStage(slug, stage, stages, id).stage;
      expect(shown).toBe("manuscript");
      const row = stageTabs(shown, id).map((t) => t.slug);
      expect(row).toEqual(expect.arrayContaining(["writing", "checklists", "package"]));
      expect(shownStage("checklists", null, stages, id).stage).toBe("manuscript");
      expect(shownStage("package", null, stages, id).stage).toBe("manuscript");
    }
  });

  it("keeps the Dissertation builder on Writing without a stage in the address, and ignores a stage that does not hold the tab", () => {
    const { stages } = resolvePathway({ studyDesign: "Analytical cross-sectional study" });
    expect(shownStage("writing", null, stages, "full_study").stage).toBe("dissertation");
    expect(shownStage("writing", "dissertation", stages, "full_study").stage).toBe("dissertation");
    expect(shownStage("writing", "manuscript", stages, "full_study").stage).toBe("manuscript");
    expect(shownStage("writing", "execution", stages, "full_study").stage).toBe("dissertation");
    expect(shownStage("writing", "nonsense", stages, "full_study").stage).toBe("dissertation");
    expect(shownStage("data", "manuscript", stages, "full_study").stage).toBe("execution");
  });
});
