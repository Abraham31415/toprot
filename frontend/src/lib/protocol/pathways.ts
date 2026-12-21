import { designFamily, type DesignFamily } from "./design-details";

// Study pathways. A project moves through up to five stages, and its study design decides which ones:
//   A full_study           Research Project > Full protocol builder > Research execution > Dissertation builder > Manuscript builder
//   B evidence_synthesis   the same five, with the protocol (a review protocol, for example for PROSPERO) optional and no REC step
//   C direct_manuscript    Research Project > Manuscript builder (case reports and narrative reviews)
//   D secondary_data       the same five, with the analysis plan optional and the REC warning on by default
// The pathways live here in code, not in the database. Per project, studies.pathway (empty means "follow the design") and
// studies.stage_settings (optional stages switched on or off) are added in a later migration; resolvePathway() already takes both.
// No stage is ever locked: a stage outside the pathway or not yet reached is only shown as not started.

export type StageId = "project" | "protocol" | "execution" | "dissertation" | "manuscript";

/** Every stage, in lifecycle order. Also the value set of the future studies.stage column. */
export const STAGE_ORDER: readonly StageId[] = ["project", "protocol", "execution", "dissertation", "manuscript"];

export const STAGE_LABEL: Record<StageId, string> = {
  project: "Research Project",
  protocol: "Full protocol builder",
  execution: "Research execution",
  dissertation: "Dissertation builder",
  manuscript: "Manuscript builder",
};

export type PathwayId = "full_study" | "evidence_synthesis" | "direct_manuscript" | "secondary_data";

/** The report document the Dissertation builder makes on each pathway. */
export type ReportKind = "dissertation" | "review_report" | "study_report";

export type PathwayStage = {
  id: StageId;
  /** An optional stage can be switched off per project in stage_settings. */
  optional?: boolean;
  /** For an optional stage: whether it is on when the project has no setting for it. */
  defaultOn?: boolean;
  /** What this stage is called on this pathway, when it differs from STAGE_LABEL (for example "Review protocol"). */
  purpose?: string;
};

export type Pathway = {
  id: PathwayId;
  letter: "A" | "B" | "C" | "D";
  label: string;
  stages: readonly PathwayStage[];
  /** Whether Research execution warns while the protocol has no REC-approved mark. */
  recWarning: "always" | "default_on" | "never";
  report: ReportKind | null;
  /** Case reports ask for the patient's consent before the manuscript. Journals require it; it is not a REC step. */
  consentCheckbox?: boolean;
};

export const PATHWAYS: Record<PathwayId, Pathway> = {
  full_study: {
    id: "full_study",
    letter: "A",
    label: "Full primary study",
    stages: [{ id: "project" }, { id: "protocol" }, { id: "execution" }, { id: "dissertation" }, { id: "manuscript" }],
    recWarning: "always",
    report: "dissertation",
  },
  evidence_synthesis: {
    id: "evidence_synthesis",
    letter: "B",
    label: "Evidence synthesis",
    stages: [
      { id: "project" },
      { id: "protocol", optional: true, defaultOn: true, purpose: "Review protocol" },
      { id: "execution", purpose: "The review" },
      { id: "dissertation", purpose: "Review report" },
      { id: "manuscript" },
    ],
    recWarning: "never",
    report: "review_report",
  },
  direct_manuscript: {
    id: "direct_manuscript",
    letter: "C",
    label: "Straight to manuscript",
    stages: [{ id: "project" }, { id: "manuscript" }],
    recWarning: "never",
    report: null,
  },
  secondary_data: {
    id: "secondary_data",
    letter: "D",
    label: "Secondary data",
    stages: [
      { id: "project" },
      { id: "protocol", optional: true, defaultOn: true, purpose: "Analysis plan" },
      { id: "execution", purpose: "Analysis" },
      { id: "dissertation", purpose: "Study report" },
      { id: "manuscript" },
    ],
    recWarning: "default_on",
    report: "study_report",
  },
};

export const PATHWAY_IDS = Object.keys(PATHWAYS) as PathwayId[];

export function isPathwayId(value: unknown): value is PathwayId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PATHWAYS, value);
}

export function isStageId(value: unknown): value is StageId {
  return typeof value === "string" && (STAGE_ORDER as readonly string[]).includes(value);
}

/**
 * The pathway for every design in the design list (STUDY_DESIGN_OPTIONS). A test checks that each listed design is here, so a design
 * added to the list must be given a pathway. Designs typed in by hand fall back to designPathway()'s patterns and the design family.
 */
export const DESIGN_PATHWAY: Record<string, PathwayId> = {
  // Cross-sectional and cohort family
  "Descriptive cross-sectional study": "full_study",
  "Analytical cross-sectional study": "full_study",
  "Prospective cohort study": "full_study",
  "Retrospective cohort study": "full_study",
  "Ambidirectional cohort study": "full_study",
  "Longitudinal (panel) study": "full_study",
  // Case-control family
  "Case-control study": "full_study",
  "Nested case-control study": "full_study",
  "Case-cohort study": "full_study",
  "Case-crossover study": "full_study",
  // Trials and other intervention studies
  "Randomised controlled trial (parallel group)": "full_study",
  "Cluster randomised controlled trial": "full_study",
  "Crossover randomised controlled trial": "full_study",
  "Factorial randomised controlled trial": "full_study",
  "Non-inferiority randomised controlled trial": "full_study",
  "Equivalence randomised controlled trial": "full_study",
  "Stepped-wedge cluster randomised trial": "full_study",
  "Pilot / feasibility trial": "full_study",
  "Quasi-experimental study (non-randomised controlled)": "full_study",
  "Before-and-after (pre-post) study": "full_study",
  "Interrupted time series": "full_study",
  "Single-arm trial": "full_study",
  // Diagnostic and prognostic
  "Diagnostic accuracy study": "full_study",
  "Screening study": "full_study",
  "Method comparison (agreement) study": "full_study",
  "Prognostic / prediction model development study": "full_study",
  "Prediction model validation study": "secondary_data",
  // Qualitative and mixed methods
  "Qualitative descriptive study": "full_study",
  "Phenomenological study": "full_study",
  "Grounded theory study": "full_study",
  "Ethnographic study": "full_study",
  "Qualitative case study": "full_study",
  "Narrative inquiry": "full_study",
  "Convergent parallel mixed-methods study": "full_study",
  "Explanatory sequential mixed-methods study": "full_study",
  "Exploratory sequential mixed-methods study": "full_study",
  "Embedded mixed-methods study": "full_study",
  // Other primary studies
  "Validation study of a questionnaire / tool": "full_study",
  "Implementation research": "full_study",
  "Laboratory-based study": "full_study",
  // Evidence synthesis
  "Systematic review": "evidence_synthesis",
  "Systematic review and meta-analysis": "evidence_synthesis",
  "Scoping review": "evidence_synthesis",
  // Straight to manuscript
  "Case report": "direct_manuscript",
  "Narrative review": "direct_manuscript",
  // Secondary data
  "Case series": "secondary_data",
  "Ecological study": "secondary_data",
  "Audit / service evaluation": "secondary_data",
  "Economic evaluation (cost-effectiveness)": "secondary_data",
  // Not in the design list yet (a later PR adds them); listed so they route correctly once added.
  "Secondary data analysis": "secondary_data",
  "Retrospective record review": "secondary_data",
};

const FAMILY_PATHWAY: Record<DesignFamily, PathwayId> = {
  cross_sectional: "full_study",
  cohort: "full_study",
  case_control: "full_study",
  trial: "full_study",
  diagnostic: "full_study",
  qualitative: "full_study",
  mixed_methods: "full_study",
  general: "full_study",
  systematic_review: "evidence_synthesis",
  narrative_review: "direct_manuscript",
  case_report: "direct_manuscript",
};

// Typed-in designs that the family rule alone would send down the wrong pathway. Tried in order, before the family.
const PATTERN_PATHWAY: readonly [RegExp, PathwayId][] = [
  [/narrative review|literature review/, "direct_manuscript"],
  [/secondary (data|analysis)|record review|chart review|records? (audit|study)|registry|database study|ecological|\baudit\b|service evaluation|case series|economic evaluation|cost[- ](effectiveness|utility|benefit)|prediction model validation|validation of a prediction model/, "secondary_data"],
];

function normalise(design: string): string {
  return design.trim().replace(/\s+/g, " ");
}

/** The pathway a study design gives, or null when no design is set yet (the project then shows all five stages). */
export function designPathway(studyDesign: string | null | undefined): PathwayId | null {
  const design = normalise(studyDesign ?? "");
  if (!design) return null;
  const exact = Object.entries(DESIGN_PATHWAY).find(([d]) => d.toLowerCase() === design.toLowerCase());
  if (exact) return exact[1];
  const lower = design.toLowerCase();
  for (const [pattern, pathway] of PATTERN_PATHWAY) if (pattern.test(lower)) return pathway;
  const family = designFamily(design);
  return family ? FAMILY_PATHWAY[family] : null;
}

/** Per-project switches, stored as studies.stage_settings. Unknown keys and non-boolean values are ignored. */
export type StageSettings = {
  /** Switch the optional protocol stage on or off (review protocol on pathway B, analysis plan on pathway D). */
  protocol?: boolean;
  /** Switch the REC warning off, for example for public or published data on pathway D. */
  recWarning?: boolean;
};

export function cleanStageSettings(raw: unknown): StageSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: StageSettings = {};
  const r = raw as Record<string, unknown>;
  if (typeof r.protocol === "boolean") out.protocol = r.protocol;
  if (typeof r.recWarning === "boolean") out.recWarning = r.recWarning;
  return out;
}

export type ResolvedPathway = {
  /** Null when the project has no design and no stored pathway yet. */
  pathway: Pathway | null;
  /** True when studies.pathway was set by hand, so changing the design does not move the project. */
  setByHand: boolean;
  /** The stages this project goes through, in order. All five when there is no pathway. */
  stages: StageId[];
  /** Optional stages of the pathway that are switched off. Their work is kept, never deleted. */
  hiddenStages: StageId[];
  recWarning: boolean;
  report: ReportKind | null;
  consentCheckbox: boolean;
};

export type PathwayInput = {
  studyDesign?: string | null;
  /** studies.pathway: empty follows the design. */
  pathway?: string | null;
  /** studies.stage_settings. */
  stageSettings?: unknown;
};

/** Everything the screens need to know about a project's pathway, from its design, stored pathway and stage settings. */
export function resolvePathway({ studyDesign, pathway: stored, stageSettings }: PathwayInput): ResolvedPathway {
  const setByHand = isPathwayId(stored);
  const id = setByHand ? (stored as PathwayId) : designPathway(studyDesign);
  const settings = cleanStageSettings(stageSettings);
  if (!id) {
    return { pathway: null, setByHand: false, stages: [...STAGE_ORDER], hiddenStages: [], recWarning: false, report: null, consentCheckbox: false };
  }
  const pathway = PATHWAYS[id];
  const stages: StageId[] = [];
  const hiddenStages: StageId[] = [];
  for (const stage of pathway.stages) {
    const on = !stage.optional || (settings[stage.id as keyof StageSettings] ?? stage.defaultOn ?? true);
    (on ? stages : hiddenStages).push(stage.id);
  }
  const recWarning = pathway.recWarning === "always" || (pathway.recWarning === "default_on" && settings.recWarning !== false);
  const consentCheckbox = designFamily(studyDesign) === "case_report";
  return { pathway, setByHand, stages, hiddenStages, recWarning, report: pathway.report, consentCheckbox };
}

/** What a stage is called on a pathway: "Review protocol" on pathway B, the plain stage name elsewhere. */
export function stagePurpose(pathway: Pathway | null, stage: StageId): string | null {
  return pathway?.stages.find((s) => s.id === stage)?.purpose ?? null;
}

/** "Stage 2 of 5" position of a stage among a project's stages, or null when the stage is not on its pathway. */
export function stagePosition(stages: readonly StageId[], stage: StageId): { index: number; total: number } | null {
  const i = stages.indexOf(stage);
  return i < 0 ? null : { index: i + 1, total: stages.length };
}

/** The stage after this one on the project's pathway, or null at the last stage or for a stage not on it. */
export function nextStage(stages: readonly StageId[], stage: StageId): StageId | null {
  const i = stages.indexOf(stage);
  return i < 0 || i === stages.length - 1 ? null : stages[i + 1];
}

/**
 * The stage to show for a project: its stored stage (studies.stage) when that is on its pathway, otherwise the next stage on the
 * pathway after it (a case report stored at "protocol" shows the Manuscript builder), or the pathway's last stage.
 */
export function effectiveStage(stored: unknown, stages: readonly StageId[]): StageId {
  const s: StageId = isStageId(stored) ? stored : "project";
  if (stages.includes(s)) return s;
  const after = STAGE_ORDER.slice(STAGE_ORDER.indexOf(s)).find((x) => stages.includes(x));
  return after ?? stages[stages.length - 1] ?? "project";
}

/** What to do next in a stage, in one line, for the dashboard card and the overview page. */
export function stageNextStep(stage: StageId, pathway: Pathway | null): string {
  switch (stage) {
    case "project":
      return "Choose the study design and invite your team.";
    case "protocol":
      // A supervisor is optional: many researchers have none on ToProt, so no step points to one.
      if (pathway?.id === "evidence_synthesis") return "Write the review protocol, then lock the version you will register.";
      if (pathway?.id === "secondary_data") return "Write the analysis plan, then lock the version you will submit.";
      return "Finish the protocol, then lock the version you will submit to the ethics committee.";
    case "execution":
      if (pathway?.id === "evidence_synthesis") return "Search, screen and extract the evidence.";
      if (pathway?.id === "secondary_data") return "Load the data into Data Studio and run the planned analysis.";
      return "Collect the data, then clean and analyse it in Data Studio.";
    case "dissertation":
      if (pathway?.report === "review_report") return "Write the review report from your results.";
      if (pathway?.report === "study_report") return "Write the study report from your results.";
      return "Write the dissertation from the approved protocol and your results.";
    case "manuscript":
      return "Prepare the manuscript for a journal.";
  }
}

/** The wording of the stage switches, at project creation and on the overview page. */
export const PROTOCOL_SWITCH_LABEL: Partial<Record<PathwayId, string>> = {
  evidence_synthesis: "Include a review protocol (for example for PROSPERO)",
  secondary_data: "Include an analysis plan",
};
export const REC_SWITCH_LABEL = "Remind me about ethics (REC) approval";

/** The switches a pathway offers: the optional protocol stage, and the REC reminder where it is on by default. */
export function stageSwitches(pathway: Pathway | null): { protocol: boolean; recWarning: boolean } {
  return {
    protocol: !!pathway?.stages.some((s) => s.id === "protocol" && s.optional),
    recWarning: pathway?.recWarning === "default_on",
  };
}
