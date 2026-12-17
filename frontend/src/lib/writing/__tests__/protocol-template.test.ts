import { describe, expect, it } from "vitest";
import { validateDoc, type Doc, type DocNode } from "../doc";
import { TEMPLATES, buildTemplateDoc, getTemplate, type TemplateId } from "../templates";
import { PROTOCOL_BLOCKS, contentText, type ProtocolSnapshot } from "../protocol-blocks";
import { HEADING_BLOCKS, blocksForSections, hasProtocolBlocks, protocolFillPlan, reportsResults } from "../protocol-template";

const FULL: ProtocolSnapshot = {
  version: 2,
  research_question: "What is the prevalence of ocular manifestations among adults with COPD?",
  study_design: "cross-sectional",
  site: "Mulago National Referral Hospital",
  setting: "Chest clinic",
  anticipated_start_date: "2027-02-01", anticipated_end_date: "2027-07-31",
  target_population: "adults with spirometry-confirmed COPD",
  inclusion_criteria: ["Aged 40 years or more"],
  exclusion_criteria: ["Known ocular trauma"],
  calculated_sample_size: 196,
  sample_size_method: "the Kish Leslie formula",
  data_collection_methods: "Structured questionnaire and slit lamp examination",
  data_sources: "Patient interview and clinical records",
  data_management_plan: "Double entry in REDCap",
  statistical_methods: "modified Poisson regression",
  primary_analysis: "prevalence with 95% confidence intervals",
  significance_level: 0.05,
  analysis_software: "Stata 18",
  ethical_approval_body: "Makerere University SOMREC",
  consent_process: "Written informed consent",
  objectives: [
    { objective_type: "primary", description: "To determine the prevalence of ocular manifestations" },
    { objective_type: "secondary", description: "To identify associated factors" },
  ],
  variables: [{ variable_name: "Cataract", variable_type: "binary", role: "outcome" }],
};

const PARTIAL: ProtocolSnapshot = {
  version: 1,
  research_question: "What is the prevalence of ocular manifestations among adults with COPD?",
  objectives: [{ objective_type: "primary", description: "To determine the prevalence of ocular manifestations" }],
  calculated_sample_size: 196,
};

const EMPTY: ProtocolSnapshot = { version: 1, inclusion_criteria: ["  "], objectives: [], variables: [] };

const titles = (id: TemplateId) => getTemplate(id).sections.map((s) => s.title);
const headingText = (n: DocNode) => (n.content ?? []).map((c) => c.text ?? "").join("");

/** Each protocol block in the document, with the heading it sits under. */
function placed(doc: Doc): { heading: string; field: string; text: string }[] {
  let heading = "";
  const out: { heading: string; field: string; text: string }[] = [];
  for (const n of doc.content ?? []) {
    if (n.type === "heading") heading = headingText(n);
    if (n.type === "protocolBlock") out.push({ heading, field: String(n.attrs?.field), text: contentText(n.content ?? []) });
  }
  return out;
}

describe("heading to protocol block mapping", () => {
  it("names only real headings of each template and real protocol blocks", () => {
    const blockIds = new Set<string>(PROTOCOL_BLOCKS.map((b) => b.id));
    for (const [id, map] of Object.entries(HEADING_BLOCKS)) {
      const t = titles(id as TemplateId);
      for (const [heading, blocks] of Object.entries(map ?? {})) {
        expect(t, `${id}: ${heading}`).toContain(heading);
        for (const b of blocks) expect(blockIds.has(b), `${id}: ${b}`).toBe(true);
      }
    }
  });

  it("maps the usual headings to the matching block", () => {
    const at = (id: TemplateId, heading: string) => blocksForSections(id, titles(id))[titles(id).indexOf(heading)];
    expect(at("research_proposal", "Objectives")).toEqual(["objectives"]);
    expect(at("research_proposal", "Eligibility criteria")).toEqual(["population"]);
    expect(at("observational_article", "Study size")).toEqual(["sample_size"]);
    expect(at("observational_article", "Statistical methods")).toEqual(["analysis"]);
    expect(at("original_article", "Participants")).toEqual(["population"]);
    expect(at("original_article", "Sample size")).toEqual(["sample_size"]);
    expect(at("original_article", "Statistical analysis")).toEqual(["analysis"]);
    expect(at("trial_article", "Eligibility criteria")).toEqual(["population"]);
  });

  it("fills a repeated heading only once, under Methods", () => {
    const t = titles("observational_article");
    const plan = blocksForSections("observational_article", t);
    const participants = t.map((x, i) => (x === "Participants" ? i : -1)).filter((i) => i >= 0);
    expect(participants).toHaveLength(2);
    expect(plan[participants[0]]).toEqual(["population"]);
    expect(plan[participants[1]]).toEqual([]);
    expect(t.indexOf("Results")).toBeGreaterThan(participants[0]);
  });

  it("never places the same block twice in one document", () => {
    for (const t of TEMPLATES) {
      const all = blocksForSections(t.id, titles(t.id), FULL).flat();
      expect(new Set(all).size, t.id).toBe(all.length);
    }
  });

  it("lists the headings that will be filled, skipping parts the protocol leaves empty", () => {
    expect(protocolFillPlan("research_proposal", titles("research_proposal"), PARTIAL)).toEqual([
      { heading: "Research question", blocks: ["Research question"] },
      { heading: "Objectives", blocks: ["Objectives"] },
      { heading: "Sample size and sampling", blocks: ["Sample size"] },
    ]);
    expect(protocolFillPlan("research_proposal", titles("research_proposal"), EMPTY)).toEqual([]);
    expect(protocolFillPlan("research_proposal", titles("research_proposal"), null)).toEqual([]);
    expect(protocolFillPlan("case_report", titles("case_report"), FULL)).toEqual([]);
  });

  it("asks for a past-tense rewrite only where results are reported", () => {
    expect(reportsResults("research_proposal")).toBe(false);
    for (const id of ["original_article", "observational_article", "trial_article", "diagnostic_accuracy_article", "thesis", "dissertation"] as TemplateId[]) {
      expect(reportsResults(id), id).toBe(true);
    }
  });
});

describe("building a document with protocol text", () => {
  it("without a protocol, or with an empty one, gives headings only", () => {
    for (const t of TEMPLATES) {
      expect(buildTemplateDoc(t.id, EMPTY), t.id).toEqual(buildTemplateDoc(t.id));
      expect(buildTemplateDoc(t.id, null), t.id).toEqual(buildTemplateDoc(t.id));
      expect(hasProtocolBlocks(buildTemplateDoc(t.id, EMPTY))).toBe(false);
    }
  });

  it("with a partial protocol, fills only the headings it has text for", () => {
    const doc = buildTemplateDoc("research_proposal", PARTIAL);
    expect(placed(doc).map((p) => [p.heading, p.field])).toEqual([
      ["Research question", "research_question"],
      ["Objectives", "objectives"],
      ["Sample size and sampling", "sample_size"],
    ]);
    expect(validateDoc(doc)).toEqual(doc);
    // Every heading is still followed by an empty paragraph to write in; no other text is added.
    const nodes = doc.content ?? [];
    const writtenParas = nodes.filter((n) => n.type === "paragraph" && (n.content ?? []).length);
    expect(writtenParas).toEqual([]);
  });

  it("with a full protocol, places linked blocks under the matching headings of the proposal", () => {
    const doc = buildTemplateDoc("research_proposal", FULL);
    const p = placed(doc);
    expect(p.map((x) => [x.heading, x.field])).toEqual([
      ["Research question", "research_question"],
      ["Objectives", "objectives"],
      ["Study design", "design_setting"],
      ["Eligibility criteria", "population"],
      ["Sample size and sampling", "sample_size"],
      ["Study variables and operational definitions", "variables"],
      ["Data collection", "data_collection"],
      ["Data management and analysis", "analysis"],
      ["Ethical considerations", "ethics"],
    ]);
    expect(p.find((x) => x.field === "population")!.text).toContain("Known ocular trauma");
    const block = (doc.content ?? []).find((n) => n.type === "protocolBlock")!;
    expect(block.attrs).toMatchObject({ field: "research_question", version: 2 });
    expect(block.attrs?.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(validateDoc(doc)).toEqual(doc);
    expect(hasProtocolBlocks(doc)).toBe(true);
  });

  it("with a full protocol, fills STROBE methods and leaves results and discussion empty", () => {
    const doc = buildTemplateDoc("observational_article", FULL);
    const p = placed(doc);
    expect(p.map((x) => x.heading)).toEqual(["Objectives", "Study design", "Participants", "Variables", "Data sources and measurement", "Study size", "Statistical methods"]);
    const nodes = doc.content ?? [];
    const results = nodes.findIndex((n) => n.type === "heading" && headingText(n) === "Results");
    expect(nodes.slice(results).some((n) => n.type === "protocolBlock")).toBe(false);
  });

  it("gives every template a document the server accepts, with the headings unchanged", () => {
    for (const t of TEMPLATES) {
      const doc = buildTemplateDoc(t.id, FULL);
      expect(() => validateDoc(doc), t.id).not.toThrow();
      const heads = (doc.content ?? []).filter((n) => n.type === "heading").map(headingText);
      expect(heads, t.id).toEqual(titles(t.id));
    }
  });
});
