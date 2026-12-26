"use server";

import type { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";

export type ActionResult = { error?: string };

const CONTENT_COLUMNS = [
  "study_title",
  "short_title",
  "study_design",
  "site",
  "principal_investigator_name",
  "anticipated_start_date",
  "anticipated_end_date",
  "research_question",
  "target_population",
  "setting",
  "inclusion_criteria",
  "exclusion_criteria",
  "statistical_methods",
  "primary_analysis",
  "significance_level",
  "analysis_software",
  "sample_size_method",
  "sample_size_inputs",
  "calculated_sample_size",
  "stress_test_results",
  "data_collection_methods",
  "data_sources",
  "data_management_plan",
  "ethical_approval_body",
  "consent_process",
  "risks_and_benefits",
  "confidentiality_plan",
  "design_details",
  "background",
  "scope",
  "analysis_plan",
  "sites",
  "objective_sample_sizes",
  "literature_review_id",
  "conceptual_framework",
  "protocol_document_id",
  "front_matter",
  "study_limitations",
  "dissemination_plan",
  "budget",
  "work_plan",
  "extra_appendices",
] as const;

async function supersedeCurrentlyRegistered(
  supabase: Awaited<ReturnType<typeof createClient>>,
  studyId: string,
  exceptVersionId: string,
) {
  await supabase
    .from("protocol_versions")
    .update({ status: "superseded" })
    .eq("study_id", studyId)
    .eq("status", "registered")
    .neq("id", exceptVersionId);
}

export async function registerProtocolVersion(
  versionId: string,
  studyId: string,
): Promise<ActionResult> {
  const access = await requireProject(studyId, "lock_protocol");
  if (!access.ok) return { error: access.error };
  const { supabase, userId } = access;
  const profile = { id: userId };

  await supersedeCurrentlyRegistered(supabase, studyId, versionId);

  const { error } = await supabase
    .from("protocol_versions")
    .update({
      status: "registered",
      registered_at: new Date().toISOString(),
      registration_method: "self",
      registered_by: profile.id,
    })
    .eq("id", versionId)
    .eq("status", "draft");

  if (error) return { error: error.message };

  revalidatePath(`/studies/${studyId}/protocol`);
  return {};
}

export async function requestSupervisorApproval(
  versionId: string,
  studyId: string,
): Promise<ActionResult> {
  const access = await requireProject(studyId, "lock_protocol");
  if (!access.ok) return { error: access.error };
  const { supabase } = access;

  const { count } = await supabase
    .from("project_memberships")
    .select("user_id", { count: "exact", head: true })
    .eq("study_id", studyId)
    .eq("role", "reviewer");

  if (!count) return { error: "No supervisor is attached to this study yet." };

  const { error } = await supabase
    .from("protocol_versions")
    .update({ approval_requested_at: new Date().toISOString() })
    .eq("id", versionId)
    .eq("status", "draft");

  if (error) return { error: error.message };

  revalidatePath(`/studies/${studyId}/protocol`);
  return {};
}

export async function approveAndLockProtocol(
  versionId: string,
  studyId: string,
): Promise<ActionResult> {
  const access = await requireProject(studyId, "review");
  if (!access.ok) return { error: access.error };
  const { supabase, userId } = access;
  const profile = { id: userId };

  await supersedeCurrentlyRegistered(supabase, studyId, versionId);

  const { error } = await supabase
    .from("protocol_versions")
    .update({
      status: "registered",
      registered_at: new Date().toISOString(),
      registration_method: "supervisor_approved",
      registered_by: profile.id,
      approved_by: profile.id,
    })
    .eq("id", versionId)
    .eq("status", "draft");

  if (error) return { error: error.message };

  revalidatePath(`/studies/${studyId}/protocol`);
  return {};
}

/**
 * A copy of a Writing document linked to the protocol, for a new protocol version, with its figures copied into the copy's own
 * folder (a figure must belong to its document). Null when the original no longer exists.
 */
async function copyLinkedDocument(
  supabase: Awaited<ReturnType<typeof createClient>>, studyId: string, id: string, versionNumber: number, userId: string,
): Promise<string | null> {
  const { data: ms } = await supabase.from("manuscripts").select("title, template, style_id, content, word_count").eq("id", id).eq("study_id", studyId).maybeSingle();
  if (!ms) return null;
  const base = String(ms.title).replace(/\s*\(version \d+\)$/, "");
  const { data } = await supabase.from("manuscripts").insert({
    study_id: studyId, title: `${base} (version ${versionNumber})`.slice(0, 200), template: ms.template, style_id: ms.style_id, content: ms.content, word_count: ms.word_count,
  }).select("id").single();
  const copyId = (data?.id as string | undefined) ?? null;
  if (!copyId) return null;
  // Figures: each file is copied into the new document's folder and the copy's figure nodes point at the copies.
  type N = { type: string; attrs?: Record<string, unknown>; content?: N[] };
  const moves: [string, string][] = [];
  const walk = (n: N): N => {
    if (n.type === "figure" && typeof n.attrs?.path === "string") {
      const ext = n.attrs.path.split(".").pop();
      const to = `${userId}/${copyId}/${crypto.randomUUID()}.${ext}`;
      moves.push([n.attrs.path, to]);
      return { ...n, attrs: { ...n.attrs, path: to } };
    }
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  const content = walk(ms.content as N);
  if (moves.length) {
    const copied = await Promise.all(moves.map(([from, to]) => supabase.storage.from("manuscript-figures").copy(from, to)));
    if (copied.every((c) => !c.error)) {
      await supabase.rpc("save_manuscript", { p_id: copyId, p_base_revision: 1, p_title: `${base} (version ${versionNumber})`.slice(0, 200), p_content: content, p_word_count: ms.word_count, p_snapshot: false, p_label: null });
    }
  }
  return copyId;
}

export async function createAmendment(
  studyId: string,
  currentVersionId: string,
  reason: string,
): Promise<ActionResult & { newVersionId?: string }> {
  if (!reason.trim()) return { error: "A reason for the amendment is required." };

  const access = await requireProject(studyId, "lock_protocol");
  if (!access.ok) return { error: access.error };
  const { supabase, userId } = access;
  const profile = { id: userId };

  const { data: current, error: currentError } = await supabase
    .from("protocol_versions")
    .select("*")
    .eq("id", currentVersionId)
    .single();

  if (currentError || !current) return { error: currentError?.message ?? "Version not found." };
  if (current.status !== "registered") {
    return { error: "Only a registered version can be amended." };
  }

  const contentPatch = Object.fromEntries(
    CONTENT_COLUMNS.map((col) => [col, current[col as keyof typeof current]]),
  );
  // Chapter two and the full protocol are Writing documents. The new version gets its own copy of each to edit, so the registered
  // version's stay as they were.
  for (const col of ["literature_review_id", "protocol_document_id"] as const) {
    if (typeof contentPatch[col] === "string") contentPatch[col] = await copyLinkedDocument(supabase, studyId, contentPatch[col], current.version_number + 1, userId);
  }

  const { data: newVersion, error: insertError } = await supabase
    .from("protocol_versions")
    .insert({
      study_id: studyId,
      version_number: current.version_number + 1,
      status: "draft",
      ...contentPatch,
    })
    .select("id")
    .single();

  if (insertError || !newVersion) return { error: insertError?.message ?? "Could not create amendment." };

  const [{ data: objectives }, { data: variables }] = await Promise.all([
    supabase.from("protocol_objectives").select("*").eq("protocol_version_id", currentVersionId),
    supabase.from("protocol_variables").select("*").eq("protocol_version_id", currentVersionId),
  ]);

  if (objectives?.length) {
    await supabase.from("protocol_objectives").insert(
      // ref and research_question are copied when present (after the research questions migration), so links keep pointing to
      // the same objectives in the new version.
      objectives.map(({ objective_type, description, display_order, ref, research_question }) => ({
        protocol_version_id: newVersion.id,
        objective_type,
        description,
        display_order,
        ...(ref ? { ref } : {}),
        ...(research_question !== undefined ? { research_question } : {}),
      })),
    );
  }

  if (variables?.length) {
    await supabase.from("protocol_variables").insert(
      variables.map(
        ({
          variable_name,
          variable_slug,
          variable_type,
          role,
          unit,
          value_labels,
          measurement_timepoint,
          description,
          display_order,
          objective_refs,
          variable_group,
        }) => ({
          protocol_version_id: newVersion.id,
          variable_name,
          variable_slug,
          variable_type,
          role,
          unit,
          value_labels,
          measurement_timepoint,
          description,
          display_order,
          ...(objective_refs ? { objective_refs } : {}),
          // Present only once the variable groups migration has run, so the copy works before it too.
          ...(variable_group ? { variable_group } : {}),
        }),
      ),
    );
  }

  const { count: supervisorCount } = await supabase
    .from("project_memberships")
    .select("user_id", { count: "exact", head: true })
    .eq("study_id", studyId)
    .eq("role", "reviewer");

  const supervised = !!supervisorCount;

  await supabase.from("amendments").insert({
    study_id: studyId,
    previous_version_id: currentVersionId,
    new_version_id: newVersion.id,
    reason: reason.trim(),
    status: supervised ? "proposed" : "applied",
    proposed_by: profile.id,
    reviewed_by: supervised ? null : profile.id,
    reviewed_at: supervised ? null : new Date().toISOString(),
  });

  revalidatePath(`/studies/${studyId}/protocol`);
  return { newVersionId: newVersion.id };
}

export async function reviewAmendment(
  amendmentId: string,
  studyId: string,
  decision: "approved" | "rejected",
): Promise<ActionResult> {
  const access = await requireProject(studyId, "review");
  if (!access.ok) return { error: access.error };
  const { supabase, userId } = access;
  const profile = { id: userId };
  const { error } = await supabase
    .from("amendments")
    .update({ status: decision, reviewed_by: profile.id, reviewed_at: new Date().toISOString() })
    .eq("id", amendmentId)
    .eq("status", "proposed");

  if (error) return { error: error.message };

  revalidatePath("/supervisor");
  revalidatePath(`/studies/${studyId}/protocol`);
  return {};
}
