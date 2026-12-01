"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { compareDatasets, validateAgainstProtocol, type ProtocolVariable, type Validation, type VersionDiff } from "@/lib/datastudio/lineage";
import { getVersion, loadVersionData } from "@/lib/datastudio/server";
import { DataError } from "@/lib/datastudio/types";

// Dataset compare, protocol validation and derivation links. Reads use the server's dataset loader after the project role check;
// links are written with the member's own client, so row level security decides who may record or remove one.

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => {
  if (e instanceof DataError) return { ok: false, error: e.message };
  console.error(JSON.stringify({ evt: "datastudio_lineage_error", message: (e as Error)?.message }));
  return { ok: false, error: "Something went wrong. Nothing was changed. Try again." };
};
async function access(studyId: string, need: "read" | "write") {
  if (!isUuid(studyId)) throw new DataError("Invalid project.");
  const a = await requireProject(studyId, need);
  if (!a.ok) throw new DataError(a.error);
  return a;
}
const RELATIONS = ["merged_from", "appended_from", "subset_of", "recoded_from", "derived_from"] as const;

/** Compares two versions (of the same dataset or of two datasets in this project). */
export async function compareVersions(studyId: string, a: { datasetId: string; versionId: string }, b: { datasetId: string; versionId: string }, key?: string | null): Promise<Result<VersionDiff>> {
  try {
    await access(studyId, "read");
    for (const x of [a.datasetId, a.versionId, b.datasetId, b.versionId]) if (!isUuid(x)) throw new DataError("Unknown version.");
    if (key != null && (typeof key !== "string" || key.length > 64)) throw new DataError("Unknown key column.");
    const [va, vb] = await Promise.all([getVersion(studyId, a.datasetId, a.versionId), getVersion(studyId, b.datasetId, b.versionId)]);
    const [da, db] = await Promise.all([loadVersionData(va), loadVersionData(vb)]);
    return { ok: true, data: compareDatasets(da, db, key || null) };
  } catch (e) { return fail(e); }
}

/** Checks a version against the protocol variables mapped to its dataset (protocol to Data Studio mapping). */
export async function validateVersion(studyId: string, datasetId: string, versionId?: string | null): Promise<Result<Validation>> {
  try {
    const acc = await access(studyId, "read");
    if (!isUuid(datasetId) || (versionId != null && !isUuid(versionId))) throw new DataError("Unknown version.");
    const db = acc.supabase;
    const [{ data: pv }, { data: maps }] = await Promise.all([
      db.from("protocol_versions").select("id").eq("study_id", studyId).order("version_number", { ascending: false }).limit(1).maybeSingle(),
      db.from("ds_variable_mappings").select("variable_slug, column_name").eq("study_id", studyId).eq("dataset_id", datasetId),
    ]);
    if (!pv) throw new DataError("This project has no protocol yet.");
    const { data: vars } = await db.from("protocol_variables").select("variable_name, variable_slug, variable_type, role, value_labels").eq("protocol_version_id", pv.id).order("display_order");
    const protocolVars: ProtocolVariable[] = (vars ?? []).map((v) => ({
      slug: v.variable_slug as string, name: v.variable_name as string, type: v.variable_type as ProtocolVariable["type"], role: v.role as string,
      valueLabels: (v.value_labels && typeof v.value_labels === "object" ? v.value_labels : null) as Record<string, string> | null,
    }));
    const d = await loadVersionData(await getVersion(studyId, datasetId, versionId ?? null));
    return { ok: true, data: validateAgainstProtocol(protocolVars, (maps ?? []).map((m) => ({ slug: m.variable_slug as string, column: m.column_name as string })), d) };
  } catch (e) { return fail(e); }
}

/** Records that a version of one dataset was made from a version of another. */
export async function recordDatasetLink(studyId: string, sourceVersionId: string, targetVersionId: string, relation: string, note: string): Promise<Result<null>> {
  try {
    const acc = await access(studyId, "write");
    if (!isUuid(sourceVersionId) || !isUuid(targetVersionId)) throw new DataError("Unknown version.");
    if (sourceVersionId === targetVersionId) throw new DataError("Choose two different versions.");
    if (!(RELATIONS as readonly string[]).includes(relation)) throw new DataError("Unknown relation.");
    const { error } = await acc.supabase.from("ds_dataset_links").insert({
      study_id: studyId, source_version_id: sourceVersionId, target_version_id: targetVersionId, relation, note: note.replace(/\s+/g, " ").trim().slice(0, 500), created_by: acc.userId,
    });
    if (error) {
      if (error.message.includes("link_same_dataset")) throw new DataError("Both versions belong to the same dataset; its version history already records that.");
      if (error.message.includes("duplicate key")) throw new DataError("That link is already recorded.");
      if (error.message.includes("link_version_not_in_project")) throw new DataError("Both versions must belong to this project.");
      throw new DataError("Could not record the link.");
    }
    revalidatePath(`/studies/${studyId}/data`, "layout");
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}

export async function deleteDatasetLink(studyId: string, linkId: string): Promise<Result<null>> {
  try {
    const acc = await access(studyId, "write");
    if (!isUuid(linkId)) throw new DataError("Unknown link.");
    const { data, error } = await acc.supabase.from("ds_dataset_links").delete().eq("id", linkId).eq("study_id", studyId).select("id");
    if (error || !data?.length) throw new DataError("Could not remove the link.");
    revalidatePath(`/studies/${studyId}/data`, "layout");
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}
