import type { TemplateId } from "./templates";
import { buildBlockContent, blockLabel, type ProtocolBlockId, type ProtocolSnapshot } from "./protocol-blocks";

// Which protocol blocks go under which template heading when a manuscript starts "with text from my protocol".
// Only headings listed here are filled, each block is used at most once per document, and a heading is filled at its first
// occurrence only (STROBE and STARD have "Participants" under both Methods and Results; the protocol belongs under Methods).
// A block the protocol has nothing for is skipped, so its heading stays empty: no placeholder text is ever inserted.

export const HEADING_BLOCKS: Partial<Record<TemplateId, Record<string, ProtocolBlockId[]>>> = {
  research_proposal: {
    "Research question": ["research_question"],
    "Objectives": ["objectives"],
    "Study design": ["design_setting"],
    "Eligibility criteria": ["population"],
    "Sample size and sampling": ["sample_size"],
    "Study variables and operational definitions": ["variables"],
    "Data collection": ["data_collection"],
    "Data management and analysis": ["analysis"],
    "Ethical considerations": ["ethics"],
  },
  original_article: {
    "Study design and setting": ["design_setting"],
    "Participants": ["population"],
    "Variables and measurement": ["variables", "data_collection"],
    "Sample size": ["sample_size"],
    "Statistical analysis": ["analysis"],
    "Ethical considerations": ["ethics"],
  },
  observational_article: {
    "Objectives": ["objectives"],
    "Study design": ["design_setting"],
    "Participants": ["population"],
    "Variables": ["variables"],
    "Data sources and measurement": ["data_collection"],
    "Study size": ["sample_size"],
    "Statistical methods": ["analysis"],
  },
  trial_article: {
    "Objectives": ["objectives"],
    "Trial design": ["design_setting"],
    "Eligibility criteria": ["population"],
    "Outcomes": ["variables"],
    "Sample size": ["sample_size"],
    "Statistical methods": ["analysis"],
  },
  diagnostic_accuracy_article: {
    "Study objectives and hypotheses": ["objectives"],
    "Study design": ["design_setting"],
    "Participants": ["population"],
    "Analysis": ["analysis", "sample_size"],
  },
  systematic_review: {
    "Objectives": ["objectives"],
    "Eligibility criteria": ["population"],
    "Synthesis methods": ["analysis"],
  },
  thesis: {
    "Objectives": ["research_question", "objectives"],
    "Operational definitions": ["variables"],
    "Study design and setting": ["design_setting"],
    "Population and sampling": ["population", "sample_size"],
    "Data collection": ["data_collection"],
    "Data analysis": ["analysis"],
    "Ethical considerations": ["ethics"],
  },
  dissertation: {
    "Research questions and hypotheses": ["research_question", "objectives"],
    "Research design": ["design_setting"],
    "Study population and sampling": ["population", "sample_size"],
    "Instruments and data collection": ["variables", "data_collection"],
    "Data analysis": ["analysis"],
    "Ethical considerations": ["ethics"],
  },
};

/**
 * Templates that report a finished study. Protocol text is written in the future tense ("will be recruited"), so when it is
 * copied into one of these the person is told to rewrite it in the past tense and add the results.
 */
const REPORTS_RESULTS = new Set<TemplateId>([
  "original_article", "observational_article", "trial_article", "diagnostic_accuracy_article", "systematic_review", "thesis", "dissertation",
]);
export const reportsResults = (id: TemplateId) => REPORTS_RESULTS.has(id);

export const TENSE_NOTE =
  "Text placed from your protocol is copied as written, in the future tense. Rewrite it in the past tense to describe what was done, and add your results.";

/**
 * The protocol blocks for each heading of a template, in heading order, given a list of the template's section titles.
 * Returns one entry per section (an empty list where nothing is placed). With a snapshot, blocks the protocol has nothing for
 * are left out; without one, every mapped block is listed.
 */
export function blocksForSections(id: TemplateId, titles: string[], p?: ProtocolSnapshot | null): ProtocolBlockId[][] {
  const map = HEADING_BLOCKS[id] ?? {};
  const seenHeading = new Set<string>(), usedBlock = new Set<ProtocolBlockId>();
  return titles.map((title) => {
    const blocks = map[title];
    if (!blocks || seenHeading.has(title)) return [];
    seenHeading.add(title);
    const out = blocks.filter((b) => !usedBlock.has(b) && (!p || buildBlockContent(b, p).length > 0));
    out.forEach((b) => usedBlock.add(b));
    return out;
  });
}

export type FillPlanItem = { heading: string; blocks: string[] };

/** The headings that will receive protocol text, with the labels of the blocks each gets. Shown in the new-manuscript form. */
export function protocolFillPlan(id: TemplateId, titles: string[], p: ProtocolSnapshot | null | undefined): FillPlanItem[] {
  if (!p) return [];
  return blocksForSections(id, titles, p)
    .map((blocks, i) => ({ heading: titles[i], blocks: blocks.map(blockLabel) }))
    .filter((x) => x.blocks.length > 0);
}

/** Whether a document still holds any linked protocol block (one the person has not unlinked). */
export function hasProtocolBlocks(doc: { content?: { type: string; content?: unknown[] }[] } | null | undefined): boolean {
  const walk = (nodes: unknown[] | undefined): boolean =>
    (nodes ?? []).some((n) => { const x = n as { type?: string; content?: unknown[] }; return x?.type === "protocolBlock" || walk(x?.content); });
  return walk(doc?.content);
}
