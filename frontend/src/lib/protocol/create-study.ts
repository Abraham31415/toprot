import type { SupabaseClient } from "@supabase/supabase-js";
import { MILESTONE_TYPES } from "@/lib/protocol/milestones";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { cleanStageSettings, resolvePathway, type StageId, type StageSettings } from "@/lib/protocol/pathways";
import { noteLimitHit } from "@/lib/analytics/usage-count";

export type CreateStudyResult = { id: string; stage: StageId; error?: undefined } | { id?: undefined; error: string };

export type CreateStudyOptions = {
  /** One of the listed designs (STUDY_DESIGN_OPTIONS), or empty when not decided yet. */
  studyDesign?: string | null;
  /** Optional stages switched on or off at creation. Only the switches the design's pathway has are kept. */
  stageSettings?: unknown;
  /** A team the owner holds a paid seat on: the project is created as a team project (the database checks the seat and the limit). */
  teamId?: string | null;
};

const LISTED_DESIGNS = new Set(STUDY_DESIGN_OPTIONS.flatMap((g) => g.options));

/**
 * The design, stage settings and starting stage for a new project. Choosing the design finishes most of Research Project, so a project
 * with a design starts at the next stage of its pathway (the Full protocol builder, or the Manuscript builder for a case report).
 */
export function newProjectSetup(options: CreateStudyOptions): { studyDesign: string | null; stageSettings: StageSettings; stage: StageId } | { error: string } {
  const design = (options.studyDesign ?? "").trim();
  if (design && !LISTED_DESIGNS.has(design)) return { error: "Pick a study design from the list, or leave it for later." };
  if (!design) return { studyDesign: null, stageSettings: {}, stage: "project" };
  const resolved = resolvePathway({ studyDesign: design });
  const raw = cleanStageSettings(options.stageSettings);
  const settings: StageSettings = {};
  const optionalProtocol = resolved.pathway?.stages.some((s) => s.id === "protocol" && s.optional);
  if (optionalProtocol && raw.protocol === false) settings.protocol = false;
  if (resolved.pathway?.recWarning === "default_on" && raw.recWarning === false) settings.recWarning = false;
  const stages = resolvePathway({ studyDesign: design, stageSettings: settings }).stages;
  return { studyDesign: design, stageSettings: settings, stage: stages[1] ?? "project" };
}

/** Creates a project with its first protocol version and its milestones, as the signed-in owner (row level security applies). */
export async function createStudyRecord(supabase: SupabaseClient, ownerId: string, rawTitle: string, options: CreateStudyOptions = {}): Promise<CreateStudyResult> {
  const title = rawTitle.trim();
  if (!title) return { error: "Study title is required." };
  const setup = newProjectSetup(options);
  if ("error" in setup) return { error: setup.error };

  // A project with no design is inserted exactly as before, so creating one works whether or not the stage columns exist yet.
  const row: Record<string, unknown> = setup.studyDesign
    ? { owner_id: ownerId, title, stage: setup.stage, stage_settings: setup.stageSettings }
    : { owner_id: ownerId, title };
  if (options.teamId) row.team_id = options.teamId;
  const { data: study, error: studyError } = await supabase.from("studies").insert(row).select("id").single();
  if (studyError) await noteLimitHit(studyError.message);
  if (studyError?.message?.includes("plan_project_limit")) {
    return { error: `You have reached the project limit for your plan${studyError.details ? ` (${studyError.details})` : ""}. Delete a project you no longer need, or open Billing to see the plans.` };
  }
  if (studyError?.message?.includes("team_project_limit")) return { error: "The team has reached its project limit. Ask the team owner about it, or delete a team project you no longer need." };
  if (studyError?.message?.includes("not_team_member")) return { error: "You need a paid seat on this team to create a team project." };
  if (studyError || !study) return { error: studyError?.message ?? "Could not create study." };

  const { error: versionError } = await supabase
    .from("protocol_versions")
    .insert({ study_id: study.id, version_number: 1, status: "draft", study_title: title, study_design: setup.studyDesign });
  if (versionError) return { error: versionError.message };

  const { error: milestonesError } = await supabase.from("milestones").insert(MILESTONE_TYPES.map((milestone_type) => ({ study_id: study.id, milestone_type })));
  if (milestonesError) return { error: milestonesError.message };

  return { id: study.id as string, stage: setup.stage };
}
