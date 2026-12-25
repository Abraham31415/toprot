import { describe, expect, it } from "vitest";
import { FAMILY_FIELDS, designFamily, fieldsForDesign, type DesignFamily } from "@/lib/protocol/design-details";
import { visibleSections, SECTION_KEYS, type SectionKey } from "@/lib/protocol/quality";
import { getTemplate, templateForStudy, type TemplateId } from "../templates";
import { PROTOCOL_BLOCKS, type ProtocolBlockId } from "../protocol-blocks";
import { blocksForSections } from "../protocol-template";

// Every part of the protocol a study can fill should land under some heading of the templates that study would use, so text the
// researcher wrote in the protocol is never silently left out of their manuscript. Anything deliberately left out is listed below.

/** The common protocol blocks each protocol section fills. The design section fills the design topics instead. */
const SECTION_BLOCKS: Record<SectionKey, ProtocolBlockId[]> = {
  identity: ["study_design", "setting"],
  // Joined into Background, Problem statement and Justification by the full protocol download; not a Writing block yet.
  background: [],
  objectives: ["research_question", "objectives"],
  population: ["population"],
  design: [],
  variables: ["variables"],
  statistics: ["analysis"],
  sample_size: ["sample_size"],
  data_collection: ["data_collection"],
  ethics: ["ethics"],
};

/** Common blocks that belong to no single heading. */
const NOT_SECTION_BLOCKS: ProtocolBlockId[] = [
  // A summary of the design, population, sample size and analysis together, for a person to insert where they want it. The parts
  // it summarises are placed under their own headings.
  "methods_paragraph",
  // A proposal and thesis heading (placed there); journal articles have no conceptual framework section.
  "conceptual_framework",
  // The study protocol template's own parts (reorganisation plan, PR 14), placed there: the introduction's parts and the appendices.
  "background_section", "problem_statement", "justification", "scope", "consent_form", "questionnaires", "data_management_plan", "analysis_plan",
  // The full protocol document's front matter and chapter three parts (20270316090000), placed there; the proposal template has
  // Limitations and Dissemination plan headings for the last two as well. Journal articles and reports have none of them.
  "declaration", "approval", "abbreviations", "operational_definitions", "abstract", "site_setting", "study_period", "site_allocation",
  "limitations", "dissemination", "budget", "work_plan",
];

/** A sample design for each family. */
const SAMPLE_DESIGN: Record<DesignFamily, string> = {
  cross_sectional: "Descriptive cross-sectional study",
  cohort: "Prospective cohort study",
  case_control: "Case-control study",
  trial: "Randomised controlled trial (parallel group)",
  diagnostic: "Diagnostic accuracy study",
  systematic_review: "Systematic review and meta-analysis",
  narrative_review: "Narrative review",
  qualitative: "Phenomenological study",
  mixed_methods: "Mixed-methods study",
  case_report: "Case report",
  general: "Implementation research",
};

/** Blocks deliberately not placed for a family, with the reason. */
const EXCEPTIONS: Partial<Record<DesignFamily, Partial<Record<ProtocolBlockId, string>>>> = {
  case_report: {
    study_design: "CARE has no design heading: the title and introduction already say it is a case report.",
    setting: "CARE has no setting heading, and where the patient was seen is written by hand into the patient information.",
  },
  narrative_review: {
    setting: "A narrative review has no study site.",
    ethics: "A narrative review of published work needs no ethics section; journals ask only for competing interests.",
  },
  systematic_review: {
    setting: "A review has no study site; PRISMA asks for the dates each source was searched under Information sources instead.",
  },
};

/** The templates a study of this family would use: the proposal, its write-up, thesis and dissertation; reviews and case reports only their own. */
function templatesFor(design: string): TemplateId[] {
  const own = templateForStudy(design, "draft");
  if (own !== "research_proposal") return [own];
  return ["research_proposal", templateForStudy(design, "registered"), "thesis", "dissertation"];
}

function fillable(design: string): ProtocolBlockId[] {
  const common = visibleSections(design).flatMap((k) => SECTION_BLOCKS[k]);
  const topics = fieldsForDesign(design).map((f) => f.topic);
  return [...new Set<ProtocolBlockId>([...common, ...topics])];
}

describe("every protocol block a design can fill has a heading", () => {
  it("the section list accounts for every common block", () => {
    const listed = new Set<string>([...SECTION_KEYS.flatMap((k) => SECTION_BLOCKS[k]), ...NOT_SECTION_BLOCKS]);
    for (const b of PROTOCOL_BLOCKS) expect(listed.has(b.id), b.id).toBe(true);
  });

  it("the sample designs cover every family", () => {
    for (const [fam, design] of Object.entries(SAMPLE_DESIGN)) expect(designFamily(design), design).toBe(fam);
    expect(Object.keys(SAMPLE_DESIGN).sort()).toEqual(Object.keys(FAMILY_FIELDS).sort());
  });

  for (const [fam, design] of Object.entries(SAMPLE_DESIGN) as [DesignFamily, string][]) {
    for (const id of templatesFor(design)) {
      it(`${fam} on ${id}`, () => {
        const placed = new Set(blocksForSections(id, getTemplate(id).sections.map((s) => s.title)).flat());
        const skipped = EXCEPTIONS[fam] ?? {};
        const missing = fillable(design).filter((b) => !placed.has(b) && !skipped[b]);
        expect(missing).toEqual([]);
      });
    }
  }

  it("every exception is still needed", () => {
    for (const [fam, skipped] of Object.entries(EXCEPTIONS) as [DesignFamily, Partial<Record<ProtocolBlockId, string>>][]) {
      const design = SAMPLE_DESIGN[fam];
      for (const b of Object.keys(skipped) as ProtocolBlockId[]) {
        expect(fillable(design), `${fam}: ${b}`).toContain(b);
        const placedSomewhere = templatesFor(design).every((id) => blocksForSections(id, getTemplate(id).sections.map((s) => s.title)).flat().includes(b));
        expect(placedSomewhere, `${fam}: ${b} is now placed, remove the exception`).toBe(false);
      }
    }
  });
});
