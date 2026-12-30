"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { randomBytes } from "node:crypto";
import { readSuggestions, type CellSuggestion } from "@/lib/evidence/fill";
import { MAX_COLUMNS, MAX_ROWS, allColumns, cleanCells, cleanColumn, customColumns, isColumn, isCustomKey, type Cells, type CustomColumn, type CustomKey } from "@/lib/evidence/model";

// The evidence table. Row level security (owners and editors write; members read) decides what is allowed; these actions check the
// project role first so the message is clear, and validate everything the browser sends.

type Out = { ok: true } | { ok: false; error: string };

export async function addToEvidence(studyId: string, referenceIds: string[]): Promise<{ ok: true; added: { id: string; referenceId: string; order: number; updatedAt: string }[] } | { ok: false; error: string }> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid project." };
  const ids = [...new Set(Array.isArray(referenceIds) ? referenceIds : [])].filter((x) => typeof x === "string" && isUuid(x));
  if (!ids.length) return { ok: false, error: "Choose at least one reference." };
  if (ids.length > 200) return { ok: false, error: "Add at most 200 references at a time." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };

  const [{ data: refs, error: refError }, { data: rows, error: rowError }] = await Promise.all([
    a.supabase.from("study_references").select("id").eq("study_id", studyId).in("id", ids),
    a.supabase.from("study_evidence").select("reference_id, display_order").eq("study_id", studyId),
  ]);
  if (refError || rowError) return { ok: false, error: "Could not read the evidence table. Try again." };
  const inTable = new Set((rows ?? []).map((r) => r.reference_id as string));
  if ((rows ?? []).length + ids.length > MAX_ROWS) return { ok: false, error: `An evidence table can hold up to ${MAX_ROWS} studies.` };
  let next = (rows ?? []).reduce((m, r) => Math.max(m, (r.display_order as number) ?? 0), -1) + 1;
  // Keep the order the user chose, and only references that belong to this project.
  const known = new Set((refs ?? []).map((r) => r.id as string));
  const insert = ids.filter((id) => known.has(id) && !inTable.has(id)).map((id) => ({ study_id: studyId, reference_id: id, cells: {}, display_order: next++, updated_by: a.userId }));
  if (!insert.length) return { ok: true, added: [] };
  const { data, error } = await a.supabase.from("study_evidence").insert(insert).select("id, reference_id, display_order, updated_at");
  if (error) return { ok: false, error: "Could not add to the evidence table. Try again." };
  revalidatePath(`/studies/${studyId}/evidence`);
  return { ok: true, added: (data ?? []).map((r) => ({ id: r.id as string, referenceId: r.reference_id as string, order: r.display_order as number, updatedAt: r.updated_at as string })) };
}

export type SaveCellsResult = { ok: true; updatedAt: string; cells: Cells } | { ok: false; error: string; conflict?: { cells: Cells; updatedAt: string } };

/**
 * Saves a row's notes. `baseUpdatedAt` is when this browser last saw the row: if someone else saved it since, nothing is written and
 * their version comes back, so one person's notes never silently replace another's.
 */
export async function saveEvidenceCells(studyId: string, rowId: string, cells: unknown, baseUpdatedAt: string): Promise<SaveCellsResult> {
  if (!isUuid(studyId) || !isUuid(rowId) || typeof baseUpdatedAt !== "string") return { ok: false, error: "Invalid request." };
  const clean = cleanCells(cells);
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const now = new Date().toISOString();
  const { data, error } = await a.supabase.from("study_evidence").update({ cells: clean, updated_by: a.userId, updated_at: now })
    .eq("id", rowId).eq("study_id", studyId).eq("updated_at", baseUpdatedAt).select("updated_at");
  if (error) return { ok: false, error: "Could not save. Your text is still on the page; try again." };
  if (data && data.length) return { ok: true, updatedAt: data[0].updated_at as string, cells: clean };
  const { data: cur } = await a.supabase.from("study_evidence").select("cells, updated_at").eq("id", rowId).eq("study_id", studyId).maybeSingle();
  if (!cur) return { ok: false, error: "That row is no longer in the evidence table." };
  return { ok: false, error: "Someone else changed this row. Their version is shown; add your notes again.", conflict: { cells: cleanCells(cur.cells), updatedAt: cur.updated_at as string } };
}

export async function removeEvidenceRow(studyId: string, rowId: string): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(rowId)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("study_evidence").delete().eq("id", rowId).eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not remove the row. Try again." };
  revalidatePath(`/studies/${studyId}/evidence`);
  return { ok: true };
}

/** Saves a new order. Only rows of this project are touched; ids the table does not hold are ignored. */
export async function reorderEvidence(studyId: string, rowIds: string[]): Promise<Out> {
  if (!isUuid(studyId) || !Array.isArray(rowIds) || rowIds.length > MAX_ROWS || !rowIds.every((x) => typeof x === "string" && isUuid(x))) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: rows, error } = await a.supabase.from("study_evidence").select("id, display_order").eq("study_id", studyId);
  if (error) return { ok: false, error: "Could not reorder. Try again." };
  const current = new Map((rows ?? []).map((r) => [r.id as string, r.display_order as number]));
  const changes = rowIds.map((id, i) => [id, i] as const).filter(([id, i]) => current.has(id) && current.get(id) !== i);
  for (const [id, i] of changes) {
    // display_order only; the notes and their timestamp are left alone so a reorder never looks like an edit.
    const { error: e } = await a.supabase.from("study_evidence").update({ display_order: i, updated_by: a.userId }).eq("id", id).eq("study_id", studyId);
    if (e) return { ok: false, error: "Could not save the new order. Try again." };
  }
  revalidatePath(`/studies/${studyId}/evidence`);
  return { ok: true };
}

// ---- The project's own columns ----

type ColumnOut = { ok: true; column: CustomColumn } | { ok: false; error: string; plan?: boolean };

/** Adds a column. The database allows it on the paid plans only (evidence_column_guard), and at most MAX_COLUMNS a project. */
export async function addEvidenceColumn(studyId: string, label: string, help: string): Promise<ColumnOut> {
  if (!isUuid(studyId)) return { ok: false, error: "Invalid project." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: rows, error: readError } = await a.supabase.from("study_evidence_columns").select("key, label, help").eq("study_id", studyId);
  if (readError) return { ok: false, error: "Could not read the columns. Try again." };
  const c = cleanColumn(label, help, allColumns(customColumns(rows)));
  if (!c.ok) return c;
  const key = `c_${randomBytes(4).toString("hex")}` as CustomKey;
  const { error } = await a.supabase.from("study_evidence_columns").insert({ study_id: studyId, key, label: c.label, help: c.help, created_by: a.userId });
  if (error) {
    if (error.message.includes("plan_required")) return { ok: false, error: "Adding your own columns is part of the paid plans.", plan: true };
    if (error.message.includes("too_many_columns")) return { ok: false, error: `A table can have up to ${MAX_COLUMNS} columns of your own.` };
    if (error.code === "23505") return { ok: false, error: `The table already has a column called "${c.label}".` };
    return { ok: false, error: "Could not add the column. Try again." };
  }
  revalidatePath(`/studies/${studyId}/evidence`);
  return { ok: true, column: { id: key, label: c.label, help: c.help } };
}

export async function updateEvidenceColumn(studyId: string, key: string, label: string, help: string): Promise<ColumnOut> {
  if (!isUuid(studyId) || !isCustomKey(key)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { data: rows } = await a.supabase.from("study_evidence_columns").select("key, label, help").eq("study_id", studyId);
  const c = cleanColumn(label, help, allColumns(customColumns(rows)), key);
  if (!c.ok) return c;
  const { data, error } = await a.supabase.from("study_evidence_columns").update({ label: c.label, help: c.help }).eq("study_id", studyId).eq("key", key).select("key");
  if (error || !data?.length) return { ok: false, error: "Could not save the column. Try again." };
  revalidatePath(`/studies/${studyId}/evidence`);
  return { ok: true, column: { id: key, label: c.label, help: c.help } };
}

/** Removes a column and its notes from every row (a database trigger does the second part). */
export async function removeEvidenceColumn(studyId: string, key: string): Promise<Out> {
  if (!isUuid(studyId) || !isCustomKey(key)) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const { error } = await a.supabase.from("study_evidence_columns").delete().eq("study_id", studyId).eq("key", key);
  if (error) return { ok: false, error: "Could not remove the column. Try again." };
  revalidatePath(`/studies/${studyId}/evidence`);
  return { ok: true };
}

// ---- Suggestions ----

/** The suggestions on file for these rows, for a page that lost an answer on the way. */
export async function loadSuggestions(studyId: string, rowIds: string[]): Promise<{ ok: true; suggestions: CellSuggestion[] } | { ok: false; error: string }> {
  if (!isUuid(studyId) || !Array.isArray(rowIds) || !rowIds.length || rowIds.length > 50 || !rowIds.every((x) => isUuid(x))) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { ok: false, error: a.error };
  const { data, error } = await a.supabase.from("study_evidence_suggestions").select("row_id, column_key, state, source, value, quote, page").eq("study_id", studyId).in("row_id", rowIds);
  return error ? { ok: false, error: "Could not read the suggestions." } : { ok: true, suggestions: readSuggestions(data) };
}

/** Marks suggestions as used (their words stay on file behind the value), puts them back to waiting after an undo, or removes the dismissed ones. The cells are saved separately. */
export async function resolveSuggestions(studyId: string, items: { rowId: string; column: string }[], how: "used" | "suggested" | "dismissed"): Promise<Out> {
  if (!isUuid(studyId) || !Array.isArray(items) || !items.length || items.length > MAX_ROWS * 20 || !["used", "suggested", "dismissed"].includes(how)
    || !items.every((x) => isUuid(x?.rowId) && (isColumn(x?.column) || isCustomKey(x?.column)))) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const byColumn = new Map<string, string[]>();
  for (const x of items) byColumn.set(x.column, [...(byColumn.get(x.column) ?? []), x.rowId]);
  for (const [column, ids] of byColumn) {
    for (let i = 0; i < ids.length; i += 100) {
      const t = a.supabase.from("study_evidence_suggestions");
      const { error } = await (how === "dismissed" ? t.delete() : t.update({ state: how }).in("state", ["used", "suggested"])).eq("study_id", studyId).eq("column_key", column).in("row_id", ids.slice(i, i + 100));
      if (error) return { ok: false, error: "Could not update the suggestions. Try again." };
    }
  }
  return { ok: true };
}
