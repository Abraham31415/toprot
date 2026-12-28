"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { questionsOf } from "@/lib/data-collection/entry";
import { responsesToDataset, type ResponseRow } from "@/lib/data-collection/to-dataset";
import { alignResponses, linksToMove, movedKeys, type VersionQuestions } from "@/lib/data-collection/versions";
import { admin, audit, getVersion, loadVersionData, projectLimits, writeVersion, type VersionRow } from "@/lib/datastudio/server";
import { isFormBase, replayCleaning, stepsSinceBase } from "@/lib/datastudio/replay";
import { DataError } from "@/lib/datastudio/types";
import { noteLimitHit } from "@/lib/analytics/usage-count";

const PAGE = 1000;

/**
 * Converts a form's responses (not the voided ones) into its Data Studio dataset (PR 23): the first time a new dataset, then a new
 * version of the same dataset each time, so analyses keep the data they used. Protocol variables with exactly the same name as a
 * column, and no link yet, are linked to it, since the questionnaire made both.
 *
 * Updating keeps the cleaning: the responses are saved as a new base version, and the cleaning steps saved since the last update are
 * applied again on top of it as one more version (lib/datastudio/replay.ts). When they cannot be applied again (a restore or a
 * combine came between, or a step no longer fits), nothing is saved and the reason is returned with `cleaningBlocked`; `fresh`
 * saves only the responses, without the earlier cleaning.
 */
export async function responsesToDatasetAction(studyId: string, formId: string, opts: { fresh?: boolean } = {}): Promise<{ datasetId?: string; rows?: number; linked?: number; reapplied?: number; staleResults?: number; error?: string; cleaningBlocked?: boolean }> {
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
      const { data, error } = await db.from("dc_responses").select("record_number, created_at, source, answers, questionnaire_version_id").eq("form_id", formId).neq("status", "void").order("record_number").range(from, from + PAGE - 1);
      if (error) throw new DataError("The responses could not be read. Try again.");
      rows.push(...((data ?? []) as ResponseRow[]));
      if (!data || data.length < PAGE) break;
    }
    if (!rows.length) throw new DataError("There are no responses to convert yet.");
    // Responses entered on an older version keep their answers in the same columns when only the wording changed (lib/data-collection/versions.ts).
    const olderIds = [...new Set(rows.map((r) => r.questionnaire_version_id).filter((v): v is string => !!v && v !== form.questionnaire_version_id))];
    const older = new Map<string, VersionQuestions>();
    if (olderIds.length) {
      const { data: vs, error } = await db.from("study_questionnaire_versions").select("id, definition, version_number").in("id", olderIds);
      if (error) throw new DataError("The questionnaire's earlier versions could not be read. Try again.");
      for (const v of vs ?? []) { const q = questionsOf(v.definition); if (q) older.set(v.id as string, { questions: q, number: v.version_number as number }); }
    }
    const { dataset, extraColumns } = responsesToDataset(qs, alignResponses(qs, form.questionnaire_version_id as string, older, rows));
    const limits = await projectLimits(studyId);
    const description = `${rows.length} response${rows.length === 1 ? "" : "s"} from the form "${form.title}" (questionnaire version ${version?.version_number ?? "?"})${extraColumns.length ? `; ${extraColumns.length} column${extraColumns.length === 1 ? "" : "s"} from older questionnaire versions kept` : ""}.`;
    const importReport = { source: "form", form_id: formId, ...(await responseMark(formId)) };
    let reapplied = 0, staleResults = 0;

    let datasetId = form.dataset_id as string | null;
    const existing = datasetId ? await db.from("ds_datasets").select("id, deleted_at").eq("id", datasetId).maybeSingle() : { data: null };
    if (datasetId && existing.data && !existing.data.deleted_at) {
      const parent = await getVersion(studyId, datasetId);
      const { base, steps } = stepsSinceBase(await versionChain(datasetId, parent));
      let cleaned: ReturnType<typeof replayCleaning> | null = null;
      if (!opts.fresh && steps === null) {
        return { cleaningBlocked: true, error: "This dataset was restored or combined since the last update, so its cleaning steps cannot be applied again by themselves. Update with the responses only, then redo the cleaning, or keep the dataset as it is." };
      }
      if (!opts.fresh && base && steps && steps.length) {
        try { cleaned = replayCleaning(await loadVersionData(base), dataset, steps); }
        catch (e) { if (e instanceof DataError) return { cleaningBlocked: true, error: `${e.message} Nothing was changed. You can update with the responses only, then redo the cleaning.` }; throw e; }
      }
      const raw = await writeVersion({ studyId, datasetId, userId: a.userId, data: dataset, parent, operations: [], description, importReport, limits });
      if (cleaned) {
        await writeVersion({ studyId, datasetId, userId: a.userId, data: cleaned.dataset, parent: raw, operations: cleaned.operations, description: `Cleaning applied again to the updated responses (${cleaned.operations.length} step${cleaned.operations.length === 1 ? "" : "s"}).`, limits });
        reapplied = cleaned.operations.length;
      }
      // Links to a column from an earlier version whose answers now sit in the current version's column follow them there.
      const moved = movedKeys(qs, older.values());
      if (moved.size) {
        const { data: links } = await db.from("ds_variable_mappings").select("variable_slug, column_name").eq("study_id", studyId).eq("dataset_id", datasetId);
        const columns = new Set((cleaned?.dataset ?? dataset).variables.map((v) => v.name));
        const now = new Date().toISOString();
        for (const l of linksToMove((links ?? []).map((m) => ({ slug: m.variable_slug as string, column: m.column_name as string })), moved, columns)) {
          await db.from("ds_variable_mappings").update({ column_name: l.column, updated_by: a.userId, updated_at: now }).eq("study_id", studyId).eq("variable_slug", l.slug).eq("dataset_id", datasetId);
        }
      }
      const { count } = await db.from("ds_analyses").select("id", { count: "exact", head: true }).eq("dataset_id", datasetId).eq("status", "completed");
      staleResults = count ?? 0;
    } else {
      const { data: ds, error } = await db.from("ds_datasets").insert({
        study_id: studyId, name: `${form.title} responses`.slice(0, 120), description: `Responses collected with the form "${form.title}". Converted again from Questionnaires to add new responses.`.slice(0, 2000),
        source_filename: null, source_format: "form", created_by: a.userId,
      }).select("id").single();
      if (error) await noteLimitHit(error.message);
      if (error || !ds) throw new DataError(error?.message.includes("ds_dataset_limit") ? `This project has reached its plan's limit of ${limits.max_datasets_per_project} datasets. Delete one or upgrade.` : "The dataset could not be created.");
      try { await writeVersion({ studyId, datasetId: ds.id, userId: a.userId, data: dataset, parent: null, operations: [], description, importReport, limits }); }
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
    await audit(studyId, a.userId, "dc_to_dataset", { form: formId, dataset: datasetId, rows: rows.length, linked, reapplied, fresh: !!opts.fresh });
    revalidatePath(`/studies/${studyId}/questionnaires`);
    revalidatePath(`/studies/${studyId}/data`);
    return { datasetId: datasetId!, rows: rows.length, linked, reapplied, staleResults };
  } catch (e) {
    if (e instanceof DataError) return { error: e.message };
    console.error(JSON.stringify({ evt: "dc_to_dataset_error", message: (e as Error)?.message }));
    return { error: "Something went wrong. Nothing was changed. Try again." };
  }
}

/** What the form's responses looked like at an update: how many (not voided) and when the last one was added or changed. */
async function responseMark(formId: string): Promise<{ responses: number; latest: string | null }> {
  const db = admin();
  const [{ count }, { data: last }] = await Promise.all([
    db.from("dc_responses").select("id", { count: "exact", head: true }).eq("form_id", formId).neq("status", "void"),
    db.from("dc_responses").select("updated_at").eq("form_id", formId).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return { responses: count ?? 0, latest: (last?.updated_at as string | undefined) ?? null };
}

/** The current version and its ancestors, newest first (at most 200). */
async function versionChain(datasetId: string, current: VersionRow): Promise<VersionRow[]> {
  const { data } = await admin().from("ds_versions").select("*").eq("dataset_id", datasetId).order("version_no", { ascending: false }).limit(1000);
  const byId = new Map(((data ?? []) as VersionRow[]).map((v) => [v.id, v]));
  const out: VersionRow[] = [];
  for (let v: VersionRow | undefined = current; v && out.length < 200; v = v.parent_version_id ? byId.get(v.parent_version_id) : undefined) out.push(v);
  return out;
}

export type FormSync = { formId: string; title: string; newResponses: number; changed: boolean; live: boolean; blocked: boolean };

/**
 * Whether a form's dataset is behind its responses: new, edited or voided responses since the last update. `live` is the plan's
 * live datasets allowance, under which Data Studio updates the dataset by itself when it is opened. Read access is enough to see it.
 */
export async function formSyncState(studyId: string, datasetId: string): Promise<FormSync | null> {
  if (!isUuid(studyId) || !isUuid(datasetId)) return null;
  const a = await requireProject(studyId, "read");
  if (!a.ok) return null;
  const db = admin();
  const { data: form } = await db.from("dc_forms").select("id, title").eq("study_id", studyId).eq("dataset_id", datasetId).maybeSingle();
  if (!form) return null;
  const current = await getVersion(studyId, datasetId).catch(() => null);
  if (!current) return null;
  const chain = await versionChain(datasetId, current);
  const { base, steps } = stepsSinceBase(chain);
  // After a restore or a combine there is no base to apply the cleaning to again, but the newest rebuild from the form still says
  // which responses the dataset has seen, so only responses since then count as new.
  const last = base ?? chain.find((v) => isFormBase(v)) ?? null;
  const now = await responseMark(form.id as string);
  const mark = (last?.import_report ?? null) as { responses?: number; latest?: string | null } | null;
  const before = typeof mark?.responses === "number" ? mark.responses : last?.n_rows ?? 0;
  const changed = now.responses !== before || (!!now.latest && !!mark?.latest && now.latest > mark.latest);
  const { data: usage } = await a.supabase.rpc("dc_usage", { p_study: studyId });
  return { formId: form.id as string, title: form.title as string, newResponses: Math.max(now.responses - before, 0), changed, live: !!(usage as { live_datasets?: boolean } | null)?.live_datasets, blocked: steps === null };
}
