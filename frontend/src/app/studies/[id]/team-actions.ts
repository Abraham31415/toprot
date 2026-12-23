"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { teamRpc } from "@/lib/collab/teams";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Moves a personal project into one of the owner's teams. Only the owner can, only when they choose it; the database checks the seat,
 * the Team plan, the team's project limit and that every editor and viewer already has a paid seat on that team.
 */
export async function moveProjectToTeam(studyId: string, teamId: string): Promise<{ error?: string }> {
  if (!isUuid(teamId)) return { error: "Choose a team." };
  const a = await requireProject(studyId, "delete_project");
  if (!a.ok) return { error: a.error };
  const r = await teamRpc(createAdminClient(), "team_project_move", { p_actor: a.userId, p_study: studyId, p_team: teamId });
  if (r.error) return { error: r.error };
  revalidatePath(`/studies/${studyId}`, "layout");
  revalidatePath(`/teams/${teamId}`, "layout");
  revalidatePath("/dashboard");
  return {};
}
