import { STAGE_ORDER, type StageId } from "@/lib/protocol/pathways";

// The five stages of a ToProt project, as the public feature pages show them. The app defines the stages in lib/protocol/pathways.ts: the
// order is taken from there, and lib/features/__tests__/pages.test.ts compares the names.

export type ProjectStage = {
  id: StageId;
  /** Its place in the project, from 1. */
  n: number;
  name: string;
  line: string;
  /** The feature page (/features/<slug>) that covers the stage, when there is one. */
  slug?: string;
};

const ABOUT: Record<StageId, { name: string; line: string; slug?: string }> = {
  project: { name: "Research project", line: "Name the study and choose its design." },
  protocol: { name: "Full protocol builder", line: "Plan the study and write the protocol.", slug: "protocol-builder" },
  execution: { name: "Research execution", line: "Collect the data, then analyse it in Data Studio.", slug: "data-studio" },
  dissertation: { name: "Dissertation builder", line: "Write up from the protocol and the results.", slug: "dissertation-builder" },
  manuscript: { name: "Manuscript builder", line: "Turn the report into a journal article.", slug: "manuscript-builder" },
};

export const PROJECT_STAGES: ProjectStage[] = STAGE_ORDER.map((id, i) => ({ id, n: i + 1, ...ABOUT[id] }));

/** A stage with the ones before and after it. */
export function stageAround(id: StageId): { stage: ProjectStage; before?: ProjectStage; after?: ProjectStage } {
  const i = PROJECT_STAGES.findIndex((s) => s.id === id);
  return { stage: PROJECT_STAGES[i], before: PROJECT_STAGES[i - 1], after: PROJECT_STAGES[i + 1] };
}

/** Which study types take a shorter path (PATHWAYS in lib/protocol/pathways.ts), in words. */
export const STAGE_PATHS =
  "No stage is locked, so you can start at the one you need. Case reports and narrative reviews go straight from the project to the manuscript. For systematic reviews and studies of existing data, the protocol is optional.";
