import { describe, expect, it } from "vitest";
import type { Doc } from "@/lib/writing/doc";
import { buildTemplateDoc, getTemplate } from "@/lib/writing/templates";
import { appendExtraAppendices, insertChapterTwo } from "@/lib/writing/protocol-document";
import type { ProtocolSnapshot } from "@/lib/writing/protocol-blocks";
import { computeCompletion } from "../completion";
import { buildInitialSnapshot, SECTION_KEYS } from "../quality";
import type { ProtocolVersionRow } from "../types";
import { HEADING_STEP, citedOrder, isBlank, previewParts, protocolGaps } from "../preview";

const PARTIAL: ProtocolSnapshot = {
  version: 1,
  study_design: "cross-sectional",
  research_question: "What is the prevalence of ocular manifestations among adults with COPD?",
  objectives: [{ objective_type: "primary", description: "To determine the prevalence of ocular manifestations" }],
};

const part = (doc: Doc, title: string) => previewParts(doc).find((p) => p.title === title)!;

describe("live protocol preview", () => {
  it("links every heading of the protocol document to a builder step", () => {
    const steps = new Set<string>([...SECTION_KEYS, "document"]);
    for (const s of getTemplate("protocol").sections) {
      const step = HEADING_STEP[s.title.toLowerCase()];
      expect(step, s.title).toBeDefined();
      expect(steps.has(step)).toBe(true);
    }
  });

  it("marks empty parts to fill, but not chapters whose parts follow or the reference list", () => {
    const parts = previewParts(buildTemplateDoc("protocol", PARTIAL));
    const byTitle = new Map(parts.map((p) => [p.title, p]));
    expect(byTitle.get("Chapter one: Introduction")!.toFill).toBe(false);
    expect(byTitle.get("Chapter three: Methodology")!.toFill).toBe(false);
    expect(byTitle.get("Appendices")!.toFill).toBe(false);
    expect(byTitle.get("References")!.toFill).toBe(false);
    expect(byTitle.get("Background")!.toFill).toBe(true);
    // Chapter two has no parts of its own until the literature review is written.
    expect(byTitle.get("Chapter two: Literature review")!.toFill).toBe(true);
    // Filled parts carry their text; the template's empty lines are dropped.
    const objectives = byTitle.get("Objectives")!;
    expect(objectives.toFill).toBe(false);
    expect(objectives.body.every((n) => !isBlank(n))).toBe(true);
    expect(byTitle.get("Research questions")!.step).toBe("objectives");
    expect(byTitle.get("Study design")!.step).toBe("design");
  });

  it("gives chapter two's own headings its step, and a further appendix the protocol document step", () => {
    const review: Doc = { type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Burden of COPD" }] },
      { type: "paragraph", content: [{ type: "text", text: "COPD is common." }] },
    ] };
    let doc = insertChapterTwo(buildTemplateDoc("protocol", PARTIAL), review);
    doc = appendExtraAppendices(doc, [{ title: "LOCS III grading", text: "Grades." }]);
    expect(part(doc, "Chapter two: Literature review").toFill).toBe(false);
    expect(part(doc, "Burden of COPD").step).toBe("background");
    expect(part(doc, "Appendix 7: LOCS III grading").step).toBe("document");
    expect(part(doc, "Appendix 6: Analysis plan").step).toBe("statistics");
  });

  it("numbers references in the order they are first cited", () => {
    const a = "11111111-1111-4111-8111-111111111111", b = "22222222-2222-4222-8222-222222222222";
    const doc: Doc = { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "One" }, { type: "citation", attrs: { items: [{ id: b }] } }] },
      { type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: a }, { id: b }] } }] },
    ] };
    expect(citedOrder(doc)).toEqual([b, a]);
  });

  it("lists what each unfinished section still needs, for the build button", () => {
    const v = { study_title: "COPD and the eye", study_design: "cross-sectional" } as unknown as ProtocolVersionRow;
    const gaps = protocolGaps(computeCompletion(buildInitialSnapshot(v, [], [], null)));
    expect(gaps.find((g) => g.key === "identity")).toBeUndefined();
    expect(gaps.find((g) => g.key === "ethics")!.missing).toContain("ethical approval body");
  });
});
