import { describe, expect, it } from "vitest";
import { validateDoc, type Doc, type DocNode } from "../doc";
import { TEMPLATES, buildTemplateDoc, getTemplate, type TemplateId } from "../templates";
import { DESIGN_BLOCKS, PROTOCOL_BLOCKS, contentText, type ProtocolSnapshot } from "../protocol-blocks";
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
    const blockIds = new Set<string>([...PROTOCOL_BLOCKS, ...DESIGN_BLOCKS].map((b) => b.id));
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
    expect(at("research_proposal", "Objectives")[0]).toBe("objectives");
    expect(at("research_proposal", "Eligibility criteria")[0]).toBe("population");
    expect(at("observational_article", "Study size")[0]).toBe("sample_size");
    expect(at("observational_article", "Statistical methods")[0]).toBe("analysis");
    expect(at("original_article", "Participants")[0]).toBe("population");
    expect(at("original_article", "Sample size")[0]).toBe("sample_size");
    expect(at("original_article", "Statistical analysis")[0]).toBe("analysis");
    expect(at("trial_article", "Eligibility criteria")[0]).toBe("population");
  });

  it("fills a repeated heading only once, under Methods", () => {
    const t = titles("observational_article");
    const plan = blocksForSections("observational_article", t);
    const participants = t.map((x, i) => (x === "Participants" ? i : -1)).filter((i) => i >= 0);
    expect(participants).toHaveLength(2);
    expect(plan[participants[0]][0]).toBe("population");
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
    // No case-report answers in a cross-sectional protocol: only its ethics section, which every design has, is placed.
    expect(protocolFillPlan("case_report", titles("case_report"), FULL)).toEqual([{ heading: "Informed consent", blocks: ["Ethical considerations"] }]);
  });

  it("asks for a past-tense rewrite only where results are reported", () => {
    expect(reportsResults("research_proposal")).toBe(false);
    for (const id of ["original_article", "qualitative_article", "observational_article", "trial_article", "diagnostic_accuracy_article", "thesis", "dissertation"] as TemplateId[]) {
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
      ["Study design", "study_design"],
      ["Setting and population", "setting"],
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
    expect(p.map((x) => [x.heading, x.field])).toEqual([
      ["Objectives", "research_question"],
      ["Objectives", "objectives"],
      ["Study design", "study_design"],
      ["Setting", "setting"],
      ["Participants", "population"],
      ["Variables", "variables"],
      ["Data sources and measurement", "data_collection"],
      ["Study size", "sample_size"],
      ["Statistical methods", "analysis"],
      ["Ethics approval and consent", "ethics"],
    ]);
    expect(p.find((x) => x.field === "study_design")!.text).toBe("Study design: cross-sectional.");
    expect(p.find((x) => x.field === "setting")!.text).toContain("Study period: 1 February 2027 to 31 July 2027.");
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

describe("design-specific blocks", () => {
  const TRIAL: ProtocolSnapshot = {
    version: 5,
    study_design: "Randomised controlled trial (parallel group)",
    objectives: [{ objective_type: "primary", description: "To compare visual acuity at 12 weeks" }],
    design_details: {
      intervention: "Topical atropine 0.01% nightly for 12 weeks",
      comparator: "Placebo eye drops",
      sequence_generation: "Computer-generated, permuted blocks of 4",
      blinding: "Participants and outcome assessors are blinded",
      registration: "PACTR202701000000",
      // An answer kept from another design must not be placed.
      case_reason: "Not used for a trial",
    },
  };

  it("places each design topic under its own CONSORT heading", () => {
    const p = placed(buildTemplateDoc("trial_article", TRIAL));
    expect(p.map((x) => [x.heading, x.field])).toEqual([
      ["Trial registration", "registration"],
      ["Objectives", "objectives"],
      ["Trial design", "study_design"],
      ["Intervention and comparator", "intervention"],
      ["Randomisation", "randomisation"],
      ["Blinding", "blinding"],
    ]);
    expect(p.find((x) => x.field === "intervention")!.text).toBe("Intervention: Topical atropine 0.01% nightly for 12 weeks. Comparator: Placebo eye drops.");
    expect(p.some((x) => x.text.includes("Not used for a trial"))).toBe(false);
  });

  it("puts design topics under the design heading of a proposal, and the result validates", () => {
    const doc = buildTemplateDoc("research_proposal", TRIAL);
    expect(placed(doc).filter((x) => x.heading === "Study design").map((x) => x.field)).toEqual(["study_design", "intervention", "randomisation", "blinding", "registration"]);
    expect(validateDoc(doc)).toEqual(doc);
  });

  it("fills a cross-sectional proposal's sampling and definitions from design details", () => {
    const cs: ProtocolSnapshot = { ...FULL, study_design: "Descriptive cross-sectional study", design_details: { sampling_technique: "Consecutive sampling", outcome_definition: "Any ocular finding on slit lamp examination" } };
    const p = placed(buildTemplateDoc("research_proposal", cs));
    expect(p.filter((x) => x.heading === "Sample size and sampling").map((x) => x.field)).toEqual(["sample_size", "sampling"]);
    expect(p.find((x) => x.field === "outcome_definition")!.heading).toBe("Study variables and operational definitions");
  });

  it("gives a case report its own headings", () => {
    const cr: ProtocolSnapshot = { version: 1, study_design: "Case report", design_details: { case_reason: "A rare presentation", publication_consent: "Written consent from the patient" } };
    expect(protocolFillPlan("case_report", titles("case_report"), cr).map((x) => x.heading)).toEqual(["Introduction", "Informed consent"]);
    const withEthics = { ...cr, ethical_approval_body: "Makerere University SOMREC" };
    expect(protocolFillPlan("case_report", titles("case_report"), withEthics).find((x) => x.heading === "Informed consent")!.blocks)
      .toEqual(["Consent for publication", "Ethical considerations"]);
  });

  it("places the research question and objectives under Aim and objectives of an IMRaD article", () => {
    const p = placed(buildTemplateDoc("original_article", FULL));
    expect(p.filter((x) => x.heading === "Aim and objectives").map((x) => x.field)).toEqual(["research_question", "objectives"]);
    expect(p.find((x) => x.field === "ethics")!.heading).toBe("Ethical considerations");
  });

  it("places data collection and variables under STARD's test methods, and the setting under participants", () => {
    const dx: ProtocolSnapshot = { ...FULL, study_design: "Diagnostic accuracy study", design_details: { index_test: "Rapid antigen test" } };
    const p = placed(buildTemplateDoc("diagnostic_accuracy_article", dx));
    expect(p.filter((x) => x.heading === "Test methods").map((x) => x.field)).toEqual(["test_methods", "data_collection", "variables"]);
    expect(p.filter((x) => x.heading === "Participants").map((x) => x.field)).toEqual(["population", "setting"]);
    expect(p.find((x) => x.field === "ethics")!.heading).toBe("Ethics approval and consent");
  });

  it("gives a qualitative study the SRQR headings", () => {
    const q: ProtocolSnapshot = {
      ...FULL, study_design: "Phenomenological study",
      design_details: { qualitative_approach: "Phenomenology", sampling_technique: "Purposive sampling", interview_guide: "In-depth interviews in Luganda", qualitative_analysis: "Thematic analysis" },
    };
    const p = placed(buildTemplateDoc("qualitative_article", q));
    const at = (h: string) => p.filter((x) => x.heading === h).map((x) => x.field);
    expect(at("Purpose or research question")).toEqual(["research_question", "objectives"]);
    expect(at("Qualitative approach and research paradigm")).toEqual(["study_design", "qualitative_approach"]);
    expect(at("Context")).toEqual(["setting"]);
    expect(at("Sampling strategy")).toEqual(["population", "sampling"]);
    expect(at("Ethical issues pertaining to human subjects")).toEqual(["ethics"]);
    expect(at("Data collection methods")).toEqual(["qualitative_collection", "data_collection"]);
    expect(at("Data analysis")).toEqual(["qualitative_analysis", "analysis"]);
    expect(p.some((x) => x.heading === "Statistical analysis")).toBe(false);
  });
});
