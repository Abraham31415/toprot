import { fieldsForDesign } from "@/lib/protocol/design-details";
import { canvasSize, frameworkSvg, BOX_W } from "@/lib/protocol/framework";
import { cleanFrontMatter, supervisorLines } from "@/lib/protocol/front-matter";
import { SIZE_METHODS, studySize } from "@/lib/protocol/objective-sample-size";
import { buildInitialSnapshot, runTier1Checks, runTier2Checks, sectionLabelFor, sectionStatus, visibleSections, SECTION_KEYS, type QualitySnapshot } from "@/lib/protocol/quality";
import type { TitlePage } from "@/lib/writing/layout";
import { currentFramework } from "@/lib/writing/protocol-blocks";
import { buildTemplateDoc } from "@/lib/writing/templates";
import { DEMO_OBJECTIVES, DEMO_PLAN, DEMO_PROTOCOL, DEMO_RESEARCHER, DEMO_SIZES, DEMO_VARIABLES, REF } from "./study";

// What the protocol builder answers for the made-up study: the sections each design has, the checks on its text, its sample sizes, its
// framework diagram and the finished document. All of it comes from the app's own code.

/** Designs to compare, by the names in the app's own list. */
const DESIGNS = [
  { id: "cross-sectional", name: "Cross-sectional", design: DEMO_PROTOCOL.study_design! },
  { id: "trial", name: "Trial", design: "Randomised controlled trial (parallel group)" },
  { id: "qualitative", name: "Qualitative", design: "Qualitative descriptive study" },
  { id: "review", name: "Systematic review", design: "Systematic review" },
  { id: "case", name: "Case report", design: "Case report" },
];

const ANSWERS = DEMO_PROTOCOL.design_details as Record<string, string>;

/** Each design's sections, with the ones it does not use marked, and the questions only it is asked, with the made-up study's answers to its own. */
export const demoDesigns = () => DESIGNS.map((d) => {
  const used = new Set(visibleSections(d.design));
  return { ...d, sections: SECTION_KEYS.map((key) => ({ key, label: sectionLabelFor(key, d.design), used: used.has(key) })), questions: fieldsForDesign(d.design).map((f) => ({ label: f.label, list: Boolean(f.options), answer: d.design === DEMO_PROTOCOL.study_design ? ANSWERS[f.key] : undefined })) };
});

/** The sections and the messages of the quality checks, for the study as it is or with something changed. */
export function demoQuality(change: Partial<QualitySnapshot> = {}) {
  const s = { ...buildInitialSnapshot(DEMO_PROTOCOL as never, DEMO_OBJECTIVES as never, DEMO_VARIABLES), ...change };
  const shown = visibleSections(s.study_design), issues = [...runTier1Checks(s), ...runTier2Checks(s)].filter((i) => shown.includes(i.section));
  return { issues, sections: shown.map((key) => ({ key, label: sectionLabelFor(key, s.study_design), status: sectionStatus(key, s, issues) })) };
}

const methodName = (id: string) => SIZE_METHODS.find((m) => m.id === id)!.label;

/** A sample size worked out with a formula that does not fit the planned analysis, what the check says about it, and the formula that fits. */
export function demoMismatch() {
  const wrong = { ...DEMO_SIZES, calcs: { ...DEMO_SIZES.calcs, [REF.sexes]: { method: "single_proportion" as const, inputs: { p: 0.5, d: 0.05, conf: 0.95 } } } };
  const issue = demoQuality({ objective_sample_sizes: wrong }).issues.find((i) => i.id.startsWith("ss-formula"));
  if (!issue) throw new Error("The formula check says nothing");
  return { wrong: methodName("single_proportion"), right: methodName("two_means"), analysis: DEMO_PLAN[1].method, message: issue.message };
}

/** The sample size of each specific objective, the largest, and the number to recruit. */
export function demoSampleSize() {
  const s = studySize(DEMO_OBJECTIVES, DEMO_SIZES);
  return { rows: s.rows.map((r) => ({ label: r.label, method: methodName(r.calc!.method), n: r.result?.ok ? r.result.n : 0, largest: r.largest })), needed: s.largest!.n, recruit: s.final!.n, nonresponse: DEMO_SIZES.adjust.nonresponse };
}

/** The study's framework, with its outcomes moved nearer to the factors, as a researcher can drag them. */
export const demoFramework = () => {
  const fw = currentFramework(DEMO_PROTOCOL);
  return { ...fw, boxes: fw.boxes.map((b) => (b.group === "dependent" ? { ...b, x: 430 } : b)) };
};
/** The framework as the app draws it for documents, cropped to its boxes. `id` keeps the arrowhead's name apart when a page draws it twice. */
export function demoFrameworkSvg(id: string): string {
  const fw = demoFramework(), right = Math.max(...fw.boxes.map((b) => b.x)) + BOX_W + 14, { height } = canvasSize(fw), bottom = Math.max(...fw.boxes.map((b) => b.y));
  return frameworkSvg(fw).replace(/viewBox="0 0 [\d.]+ [\d.]+" width="[\d.]+" height="[\d.]+"/, `viewBox="6 8 ${right - 6} ${Math.min(height, bottom + 74) - 8}" width="100%"`).replaceAll("arrow", `arrow-${id}`);
}

export const demoProtocolDoc = () => buildTemplateDoc("protocol", DEMO_PROTOCOL);

const front = cleanFrontMatter(DEMO_PROTOCOL.front_matter);
/** The protocol's title page, from its front matter. */
export const DEMO_TITLE_PAGE: TitlePage = { author: DEMO_RESEARCHER, statement: front.statement, supervisors: supervisorLines(front).join("\n"), institution: front.institution, date: front.date };
