"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { questionsOf } from "@/lib/data-collection/entry";
import { responsesToDataset, type ResponseRow } from "@/lib/data-collection/to-dataset";
import { admin, audit, getVersion, projectLimits, writeVersion } from "@/lib/datastudio/server";
import { DataError } from "@/lib/datastudio/types";

const PAGE = 1000;

/**
 * Converts a form's responses (not the voided ones) into its Data Studio dataset (PR 23): the first time a new dataset, then a new
 * version of the same dataset each time, so analyses keep the data they used. Protocol variables with exactly the same name as a
 * column, and no link yet, are linked to it, since the questionnaire made both.
 */
export async function responsesToDatasetAction(studyId: string, formId: string): Promise<{ datasetId?: string; rows?: number; linked?: number; error?: string }> {
  try {
    if (!isUuid(formId)) throw new DataError("That form was not found.");
    const a = await requireProject(studyId, "write");
    if (!a.ok) throw new DataError(a.error);
    const db = admin();
    const { data: form } = await db.from("dc_forms").select("id, title, questionnaire_version_id, dataset_id").eq("id", formId).eq("study_id", studyId).maybeSingle();
    if (!form) throw new DataError("That form was not found.");
    const { data: version } = await db.from("study_questionnaire_versions").select("definition, version_number").eq("id", form.questionnaire_version_id).maybeSingle();
    const qs = questionsOf(version?.definition);
    if (!qs) throw new DataError("This form's questionnaire could not be read.");

    const rows: ResponseRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db.from("dc_responses").select("record_number, created_at, source, answers").eq("form_id", formId).neq("status", "void").order("record_number").range(from, from + PAGE - 1);
      if (error) throw new DataError("The responses could not be read. Try again.");
      rows.push(...((data ?? []) as ResponseRow[]));
      if (!data || data.length < PAGE) break;
    }
    if (!rows.length) throw new DataError("There are no responses to convert yet.");
    const { dataset, extraColumns } = responsesToDataset(qs, rows);
    const limits = await projectLimits(studyId);
    const description = `${rows.length} response${rows.length === 1 ? "" : "s"} from the form "${form.title}" (questionnaire version ${version?.version_number ?? "?"})${extraColumns.length ? `; ${extraColumns.length} column${extraColumns.length === 1 ? "" : "s"} from earlier versions` : ""}`;

    let datasetId = form.dataset_id as string | null;
    const existing = datasetId ? await db.from("ds_datasets").select("id, deleted_at").eq("id", datasetId).maybeSingle() : { data: null };
    if (datasetId && existing.data && !existing.data.deleted_at) {
      const parent = await getVersion(studyId, datasetId);
      await writeVersion({ studyId, datasetId, userId: a.userId, data: dataset, parent, operations: [], description, limits });
    } else {
      const { data: ds, error } = await db.from("ds_datasets").insert({
        study_id: studyId, name: `${form.title} responses`.slice(0, 120), description: `Responses collected with the form "${form.title}". Converted again from Questionnaires to add new responses.`.slice(0, 2000),
        source_filename: null, source_format: "form", created_by: a.userId,
      }).select("id").single();
      if (error || !ds) throw new DataError(error?.message.includes("ds_dataset_limit") ? `This project has reached its plan's limit of ${limits.max_datasets_per_project} datasets. Delete one or upgrade.` : "The dataset could not be created.");
      try { await writeVersion({ studyId, datasetId: ds.id, userId: a.userId, data: dataset, parent: null, operations: [], description, limits }); }
      catch (e) { await db.from("ds_datasets").delete().eq("id", ds.id); throw e; }
      datasetId = ds.id as string;
      await db.from("dc_forms").update({ dataset_id: datasetId, updated_at: new Date().toISOString() }).eq("id", formId);
    }

    // Links to protocol variables of the same name that have none yet. Existing links are never changed.
    let linked = 0;
    const { data: pv } = await a.supabase.from("protocol_versions").select("id").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
    if (pv) {
      const [{ data: pvars }, { data: maps }] = await Promise.all([
        a.supabase.from("protocol_variables").select("variable_slug").eq("protocol_version_id", pv.id),
        a.supabase.from("ds_variable_mappings").select("variable_slug").eq("study_id", studyId),
      ]);
      const mapped = new Set((maps ?? []).map((m) => m.variable_slug as string));
      const columns = new Set(dataset.variables.map((v) => v.name));
      const toLink = (pvars ?? []).map((v) => v.variable_slug as string).filter((s) => s && columns.has(s) && !mapped.has(s));
      if (toLink.length) {
        const now = new Date().toISOString();
        const { error } = await a.supabase.from("ds_variable_mappings").insert(toLink.map((s) => ({ study_id: studyId, variable_slug: s, dataset_id: datasetId, column_name: s, updated_by: a.userId, updated_at: now })));
        if (!error) linked = toLink.length;
      }
    }
    await audit(studyId, a.userId, "dc_to_dataset", { form: formId, dataset: datasetId, rows: rows.length, linked });
    revalidatePath(`/studies/${studyId}/questionnaires`);
    revalidatePath(`/studies/${studyId}/data`);
    return { datasetId: datasetId!, rows: rows.length, linked };
  } catch (e) {
    if (e instanceof DataError) return { error: e.message };
    console.error(JSON.stringify({ evt: "dc_to_dataset_error", message: (e as Error)?.message }));
    return { error: "Something went wrong. Nothing was changed. Try again." };
  }
}
