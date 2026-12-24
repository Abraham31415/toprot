"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { includedStudies } from "@/lib/review/included";
import { sameJson } from "@/lib/review/same-json";
import { cleanFields, cleanValues, extractionDataset, type ExtractedStudy, type ExtractionField, type ExtractionValues } from "@/lib/review/extraction";
import { admin, audit, getVersion, projectLimits, writeVersion } from "@/lib/datastudio/server";
import { DataError } from "@/lib/datastudio/types";

// Data extraction (20270302090000_review_extraction.sql). Row level security (members read; owners and editors write) decides what is
// allowed; these actions check the project role first so the message is clear, and validate everything the browser sends against the
// saved form.

type Db = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"];
const NOT_READY = "Data extraction is not available yet. The database update that adds it has not been applied.";
const path = (studyId: string) => `/studies/${studyId}/extraction`;

async function formFields(db: Db, studyId: string): Promise<ExtractionField[] | null> {
  const { data, error } = await db.from("review_extraction_forms").select("fields").eq("study_id", studyId).maybeSingle();
  if (error) return null;
  const c = cleanFields(data?.fields ?? []);
  return c.ok ? c.fields : [];
}

export async function saveExtractionForm(studyId: string, fields: unknown): Promise<{ ok: true; fields: ExtractionField[] } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid request." };
  const c = cleanFields(fields);
  if (!c.ok) return c;
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("review_extraction_forms").upsert({ study_id: studyId, fields: c.fields, updated_by: a.userId, updated_at: new Date().toISOString() }, { onConflict: "study_id" });
  if (error) return { ok: false, error: error.code === "42P01" ? NOT_READY : "Could not save the form. Try again." };
  revalidatePath(path(studyId));
  return { ok: true, fields: c.fields };
}

export type SavedRecord = { values: ExtractionValues; extractedBy: string | null; checkedBy: string | null; updatedAt: string };

/** Saves one included study's extracted data. A change after a check clears the check, since the checked data have changed. */
export async function saveExtraction(studyId: string, referenceId: string, values: unknown): Promise<{ ok: true; record: SavedRecord } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !isUuid(referenceId)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const fields = await formFields(a.supabase, studyId);
  if (fields === null) return { ok: false, error: NOT_READY };
  const c = cleanValues(fields, values);
  if (!c.ok) return c;
  const [{ data: incl }, { data: cur }] = await Promise.all([
    a.supabase.from("reference_screening").select("full_text").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle(),
    a.supabase.from("review_extraction_records").select("values, extracted_by, checked_by").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle(),
  ]);
  if (incl?.full_text !== "include") return { ok: false, error: "Only studies included at full text can be extracted." };
  // Data under column names that are not on the form now are kept, so a field removed and added back keeps its data.
  const known = new Set(fields.map((f) => f.key));
  const kept = Object.fromEntries(Object.entries((cur?.values ?? {}) as ExtractionValues).filter(([k]) => !known.has(k)));
  const merged: ExtractionValues = { ...kept, ...c.values };
  const same = !!cur && sameJson(cur.values, merged);
  const now = new Date().toISOString();
  const row = {
    study_id: studyId, reference_id: referenceId, values: merged, updated_by: a.userId, updated_at: now,
    extracted_by: (cur?.extracted_by as string | null) ?? a.userId,
    ...(same ? {} : { checked_by: null, checked_at: null }),
  };
  const { error } = await a.supabase.from("review_extraction_records").upsert(row, { onConflict: "study_id,reference_id" });
  if (error) return { ok: false, error: "Could not save. Try again." };
  return { ok: true, record: { values: c.values, extractedBy: row.extracted_by, checkedBy: same ? ((cur?.checked_by as string | null) ?? null) : null, updatedAt: now } };
}

/** Marks a study's extraction as checked by the signed-in person, or takes the mark off. The person who extracted it cannot check it. */
export async function setExtractionChecked(studyId: string, referenceId: string, checked: boolean): Promise<{ ok: true; checkedBy: string | null } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !isUuid(referenceId) || typeof checked !== "boolean") return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: cur } = await a.supabase.from("review_extraction_records").select("extracted_by").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle();
  if (!cur) return { ok: false, error: "Save the extracted data first." };
  if (checked && cur.extracted_by === a.userId) return { ok: false, error: "A second person checks the extraction. Ask another owner or editor of the project to check it." };
  const now = new Date().toISOString();
  const { error } = await a.supabase.from("review_extraction_records")
    .update({ checked_by: checked ? a.userId : null, checked_at: checked ? now : null, updated_by: a.userId, updated_at: now })
    .eq("study_id", studyId).eq("reference_id", referenceId);
  if (error) return { ok: false, error: "Could not save. Try again." };
  return { ok: true, checkedBy: checked ? a.userId : null };
}

/**
 * Sends the extracted data to Data Studio: the first time a new dataset, then a new version of the same dataset each time, so analyses
 * keep the data they used. One row per included study.
 */
export async function extractionToDataset(studyId: string): Promise<{ ok: true; datasetId: string; rows: number } | { ok: false; error: string }> {
  try {
    if (!isUuid(studyId)) throw new DataError("Invalid request.");
    const a = await requireProject(studyId, "write");
    if (!a.ok) throw new DataError(a.error);
    const { data: form, error: formErr } = await a.supabase.from("review_extraction_forms").select("fields, dataset_id").eq("study_id", studyId).maybeSingle();
    if (formErr) throw new DataError(NOT_READY);
    const c = cleanFields(form?.fields ?? []);
    const fields = c.ok ? c.fields : [];
    if (!fields.length) throw new DataError("Add fields to the extraction form first.");
    const [studies, { data: recs }] = await Promise.all([
      includedStudies(a.supabase, studyId),
      a.supabase.from("review_extraction_records").select("reference_id, values").eq("study_id", studyId),
    ]);
    const byRef = new Map((recs ?? []).map((r) => [r.reference_id as string, (r.values ?? {}) as ExtractionValues]));
    const rows: ExtractedStudy[] = studies.filter((s) => byRef.has(s.id)).map((s) => ({ label: s.label, year: s.year, values: byRef.get(s.id)! }));
    if (!rows.length) throw new DataError("No included study has extracted data yet.");
    const data = extractionDataset(fields, rows);
    const limits = await projectLimits(studyId);
    const description = `Extracted data from ${rows.length} included stud${rows.length === 1 ? "y" : "ies"} (review data extraction form, ${fields.length} field${fields.length === 1 ? "" : "s"}).`;
    const db = admin();
    let datasetId = (form?.dataset_id as string | null) ?? null;
    const existing = datasetId ? await db.from("ds_datasets").select("id, deleted_at").eq("id", datasetId).eq("study_id", studyId).maybeSingle() : { data: null };
    if (datasetId && existing.data && !existing.data.deleted_at) {
      const parent = await getVersion(studyId, datasetId);
      await writeVersion({ studyId, datasetId, userId: a.userId, data, parent, operations: [], description, importReport: { source: "extraction", studies: rows.length }, limits });
    } else {
      const { data: ds, error } = await db.from("ds_datasets").insert({
        study_id: studyId, name: "Review extraction", description: "Data extracted from the review's included studies. Send again from Data extraction to add new data.",
        source_filename: null, source_format: "extraction", created_by: a.userId,
      }).select("id").single();
      if (error || !ds) throw new DataError(error?.message.includes("ds_dataset_limit") ? `This project has reached its plan's limit of ${limits.max_datasets_per_project} datasets. Delete one or upgrade.` : "The dataset could not be created.");
      try { await writeVersion({ studyId, datasetId: ds.id, userId: a.userId, data, parent: null, operations: [], description, importReport: { source: "extraction", studies: rows.length }, limits }); }
      catch (e) { await db.from("ds_datasets").delete().eq("id", ds.id); throw e; }
      datasetId = ds.id as string;
      const { error: linkErr } = await a.supabase.from("review_extraction_forms").update({ dataset_id: datasetId, updated_by: a.userId, updated_at: new Date().toISOString() }).eq("study_id", studyId);
      if (linkErr) throw new DataError("The dataset was made, but could not be linked to the form. Sending again makes another one.");
    }
    await audit(studyId, a.userId, "extraction_to_dataset", { dataset: datasetId, rows: rows.length, fields: fields.length });
    revalidatePath(path(studyId));
    revalidatePath(`/studies/${studyId}/data`);
    return { ok: true, datasetId: datasetId!, rows: rows.length };
  } catch (e) {
    if (e instanceof DataError) return { ok: false, error: e.message };
    console.error(JSON.stringify({ evt: "extraction_to_dataset_error", message: (e as Error)?.message }));
    return { ok: false, error: "Something went wrong. Nothing was changed. Try again." };
  }
}

