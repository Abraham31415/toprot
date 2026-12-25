import { PATHWAYS, STAGE_ORDER, isStageId, type PathwayId, type StageId } from "./pathways";

// Which project tabs sit under which of the five stages. Every tab keeps its own URL (/studies/[id]/<slug>; the overview is /studies/[id]), so old links and
// bookmarks still work; the stage is worked out from the tab being shown. A few tabs move with the pathway: on a systematic review
// the screening and evidence tabs are the review itself, so they sit under Research execution, and a project that goes straight to
// the manuscript keeps References and Evidence under the Manuscript builder.

export const TAB_LABEL = {
  overview: "Overview",
  milestones: "Milestones",
  discussion: "Discussion",
  documents: "Documents",
  protocol: "Protocol",
  context: "Context",
  references: "References",
  evidence: "Evidence",
  screening: "Screening",
  extraction: "Extraction",
  "risk-of-bias": "Risk of bias",
  calculations: "Calculations",
  consistency: "Consistency",
  outputs: "Outputs",
  review: "Review",
  questionnaires: "Questionnaires",
  data: "Data Studio",
  deviations: "Deviations",
  writing: "Writing",
  "deviation-report": "Final report",
  checklists: "Checklists",
  package: "Publication package",
} as const;

export type TabSlug = keyof typeof TAB_LABEL;

export const TAB_SLUGS = Object.keys(TAB_LABEL) as TabSlug[];

export type StageTab = { slug: TabSlug; label: string };

const tabs = (...slugs: TabSlug[]): StageTab[] => slugs.map((slug) => ({ slug, label: TAB_LABEL[slug] }));

/** The tab row of a stage. Review (an optional supervisor's sign-off, where there is one) comes last in the protocol builder. */
export function stageTabs(stage: StageId, pathway: PathwayId | null): StageTab[] {
  const review = pathway === "evidence_synthesis";
  switch (stage) {
    case "project":
      return tabs("overview", "milestones", "discussion", "documents");
    case "protocol":
      return review
        ? tabs("protocol", "context", "references", "calculations", "consistency", "outputs", "review")
        // With no design yet every tab is shown somewhere, so the review's own tabs sit with Screening.
        : pathway === null
          ? tabs("protocol", "context", "references", "evidence", "screening", "extraction", "risk-of-bias", "calculations", "consistency", "outputs", "review")
          : tabs("protocol", "context", "references", "evidence", "screening", "calculations", "consistency", "outputs", "review");
    case "execution":
      return review ? tabs("screening", "extraction", "risk-of-bias", "evidence", "data", "deviations") : tabs("questionnaires", "data", "deviations");
    case "dissertation":
      return tabs("writing", "deviation-report");
    case "manuscript":
      return pathway === "direct_manuscript"
        ? tabs("writing", "references", "evidence", "checklists", "package")
        : tabs("writing", "checklists", "package");
  }
}

/** The tools button on every stage. */
export function toolTabs(): StageTab[] {
  return tabs("references", "documents", "discussion");
}

/**
 * The stage a tab is shown under: the first of the project's stages that holds it. A tab outside the project's path (an old link to
 * Data Studio on a case report, say) falls back to the first stage of the full lifecycle that holds it, and onPath is false.
 */
export function stageOfTab(tab: TabSlug, stages: readonly StageId[], pathway: PathwayId | null): { stage: StageId; onPath: boolean } {
  const holds = (s: StageId) => stageTabs(s, pathway).some((t) => t.slug === tab);
  const onPath = stages.find(holds);
  if (onPath) return { stage: onPath, onPath: true };
  const anywhere = STAGE_ORDER.find((s) => stageTabs(s, null).some((t) => t.slug === tab)) ?? "project";
  return { stage: anywhere, onPath: false };
}

/** A tab's address. The overview is the project's home page, /studies/[id]; every other tab keeps its old address. */
export function tabHref(studyId: string, tab: TabSlug): string {
  return tab === "overview" ? `/studies/${studyId}` : `/studies/${studyId}/${tab}`;
}

/** The stages a pathway can show, switched-off optional ones included; every stage before a design is chosen. */
function pathwayStages(pathway: PathwayId | null): readonly StageId[] {
  return pathway ? PATHWAYS[pathway].stages.map((s) => s.id) : STAGE_ORDER;
}

/**
 * A tab's address inside a given stage. A tab held by two stages (Writing sits in both the Dissertation builder and the Manuscript
 * builder) would otherwise open under the first of them, so the later stage is named in the address: /writing?stage=manuscript.
 */
export function stageTabHref(studyId: string, tab: TabSlug, stage: StageId, pathway: PathwayId | null): string {
  const first = pathwayStages(pathway).find((s) => stageTabs(s, pathway).some((t) => t.slug === tab));
  const href = tabHref(studyId, tab);
  return first && first !== stage ? `${href}?stage=${stage}` : href;
}

/** Where a stage link goes: the stage's first tab, opened in that stage. */
export function stageHref(studyId: string, stage: StageId, pathway: PathwayId | null): string {
  return stageTabHref(studyId, stageTabs(stage, pathway)[0].slug, stage, pathway);
}

/**
 * The stage a page is shown under. A stage named in the address (?stage=manuscript) wins when it is on the project's path and holds
 * the tab; otherwise the stage is worked out from the tab, as stageOfTab does.
 */
export function shownStage(tab: TabSlug, requested: unknown, stages: readonly StageId[], pathway: PathwayId | null): { stage: StageId; onPath: boolean } {
  if (isStageId(requested) && stages.includes(requested) && stageTabs(requested, pathway).some((t) => t.slug === tab)) return { stage: requested, onPath: true };
  return stageOfTab(tab, stages, pathway);
}
