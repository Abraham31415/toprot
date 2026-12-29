"use server";

import { requireProject } from "@/lib/collab/access";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { countWords, validateDoc, DocError, type Doc } from "@/lib/writing/doc";
import { isJournalId } from "@/lib/writing/journals";
import { CUSTOM_JOURNAL_ID, CustomJournalSchema } from "@/lib/writing/custom-journal";
import { buildTemplateDoc, getTemplate, isReportTemplate, isTemplateId } from "@/lib/writing/templates";
import { cutArticle, moveFigures, partWords } from "@/lib/writing/cut-article";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/refs/validate";
import type { ProtocolSnapshot } from "@/lib/writing/protocol-blocks";
import { loadProtocolSnapshot, loadReportProtocol } from "@/lib/writing/protocol-snapshot";
import type { RefRow } from "@/lib/refs/convert";
import { objectiveOptions, type LinkableObjective, type ObjectiveOption } from "@/lib/protocol/objective-links";
import { objectiveLabels } from "@/lib/protocol/options";
import { amendmentsAndDeviations as buildAmendments } from "@/lib/writing/report-sections";
import type { DocNode } from "@/lib/writing/doc";
import { normalizeDoi } from "@/lib/refs/model";
import { newestOfEach, sameAnalysis, stableJson } from "@/lib/datastudio/planned";
import { textHash } from "@/lib/writing/protocol-blocks";

// Every write goes through row-level security (owners and editors can write) and the Postgres functions
// save_manuscript / restore_manuscript_version, which refuse a stale revision. Content is validated here first,
// and the word count is recomputed on the server rather than trusted from the browser.

export type SaveResult = { ok: true; revision: number; wordCount: number } | { ok: false; error: string; conflict?: boolean };

type Student = { supabase: Awaited<ReturnType<typeof createClient>>; userId: string };

async function student(studyId?: string): Promise<Student | { error: string }> {
  // Permission comes from the project role (owner or editor), never from the profile label.
  if (studyId) {
    const a = await requireProject(studyId, "write");
    return a.ok ? { supabase: a.supabase, userId: a.userId } : { error: a.error };
  }
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to edit manuscripts." };
  return { supabase: await createClient(), userId: profile.id };
}

function cleanTitle(title: unknown): string | null {
  if (typeof title !== "string") return null;
  const t = title.replace(/\s+/g, " ").trim();
  return t.length >= 1 && t.length <= 200 ? t : null;
}
const STYLE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function mapDbError(message: string): { error: string; conflict?: boolean } {
  if (message.includes("revision_conflict")) return { error: "This manuscript was changed somewhere else (another tab or device).", conflict: true };
  if (message.includes("manuscript_not_found")) return { error: "That manuscript no longer exists." };
  if (message.includes("manuscript_forbidden")) return { error: "You do not have permission to edit this manuscript." };
  if (message.includes("content_size")) return { error: "This manuscript is too large to save. Split it into chapters or remove large tables." };
  return { error: "Could not save. Your text is still in the editor; try again in a moment." };
}

/**
 * With fromProtocol, headings that match a part of the study's current protocol start with that text as linked protocol blocks
 * (lib/writing/protocol-template.ts). The protocol is read here on the server, never taken from the browser.
 */
export async function createManuscript(
  studyId: string, template: string, title: string, styleId: string, opts: { fromProtocol?: boolean } = {},
): Promise<{ id?: string; error?: string }> {
  const s = await student(studyId);
  if ("error" in s) return s;
  if (!isUuid(studyId)) return { error: "Unknown study." };
  if (!isTemplateId(template)) return { error: "Unknown template." };
  const t = cleanTitle(title);
  if (!t) return { error: "Give the manuscript a title (up to 200 characters)." };
  const style = STYLE_ID.test(styleId) && styleId.length <= 120 ? styleId : "apa";
  // A dissertation or report is written from the REC-approved protocol (or, until one is marked, the newest locked version), and
  // remembers which; other documents use the current protocol, as before.
  const report = isReportTemplate(template) ? await loadReportProtocol(s.supabase, studyId) : null;
  const protocol = opts?.fromProtocol === true ? (report?.snapshot ?? await loadProtocolSnapshot(s.supabase, studyId)) : null;
  let content: Doc;
  try { content = validateDoc(buildTemplateDoc(template, protocol)); } catch (e) {
    console.error("createManuscript: template with protocol text did not validate", e);
    content = buildTemplateDoc(template);
  }
  const row: Record<string, unknown> = { study_id: studyId, title: t, template, style_id: style, content, word_count: countWords(content), created_by: s.userId };
  let { data, error } = await s.supabase.from("manuscripts").insert(report ? { ...row, protocol_version_id: report.versionId } : row).select("id").single();
  // Before the dissertation builder migration there is no protocol_version_id column: create the document without it.
  if (error && report && /protocol_version_id/.test(error.message)) ({ data, error } = await s.supabase.from("manuscripts").insert(row).select("id").single());
  if (error || !data) return { error: "Could not create the manuscript. Check that you own this study." };
  revalidatePath(`/studies/${studyId}/writing`);
  revalidatePath("/writing");
  return { id: data.id as string };
}

/** A new manuscript from a Word file that the browser has already turned into a document (lib/writing/docx-import.ts). */
export async function createManuscriptFromWord(studyId: string, title: string, content: unknown): Promise<{ id?: string; error?: string }> {
  const s = await student(studyId);
  if ("error" in s) return s;
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const t = cleanTitle(title);
  if (!t) return { error: "Give the document a title (up to 200 characters)." };
  let doc: Doc;
  try { doc = validateDoc(content); } catch (e) {
    return { error: e instanceof DocError ? "That Word file is too large or too complex to bring in. Split it into chapters and try again." : "That Word file could not be read." };
  }
  const { data, error } = await s.supabase
    .from("manuscripts")
    .insert({ study_id: studyId, title: t, template: "blank", style_id: "apa", content: doc, word_count: countWords(doc), created_by: s.userId })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message.includes("content_size") ? "That Word file is too large to bring in. Split it into chapters and try again." : "Could not create the document. Check that you can edit this project." };
  revalidatePath(`/studies/${studyId}/writing`);
  revalidatePath("/writing");
  return { id: data.id as string };
}

export async function saveManuscript(
  studyId: string, id: string, baseRevision: number, title: string, content: unknown,
  opts: { snapshot?: boolean; label?: string } = {},
): Promise<SaveResult> {
  const s = await student(studyId);
  if ("error" in s) return { ok: false, error: s.error };
  if (!isUuid(id) || !Number.isInteger(baseRevision) || baseRevision < 1) return { ok: false, error: "Invalid request." };
  let doc: Doc;
  try { doc = validateDoc(content, id); } catch (e) { console.error("saveManuscript validation failed", e); return { ok: false, error: e instanceof DocError || (e as Error)?.name === "DocError" ? (e as Error).message : `Invalid content (${(e as Error)?.name}: ${String((e as Error)?.message).slice(0, 120)}).` }; }
  const t = cleanTitle(title);
  if (!t) return { ok: false, error: "The title must be 1 to 200 characters." };
  const wordCount = countWords(doc);
  const label = opts.snapshot ? (opts.label ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || "Saved version" : null;
  const { data, error } = await s.supabase.rpc("save_manuscript", {
    p_id: id, p_base_revision: baseRevision, p_title: t, p_content: doc, p_word_count: wordCount, p_snapshot: !!opts.snapshot, p_label: label,
  });
  if (error) return { ok: false, ...mapDbError(error.message) };
  if (opts.snapshot) revalidatePath(`/studies/${studyId}/writing/${id}`);
  return { ok: true, revision: data as number, wordCount };
}

/**
 * The user chose to keep this tab's text over a newer saved copy. The newer copy is kept as a restore point first,
 * so nothing is lost, then this text is saved on top of it.
 */
export async function overwriteManuscript(studyId: string, id: string, title: string, content: unknown): Promise<SaveResult> {
  const s = await student(studyId);
  if ("error" in s) return { ok: false, error: s.error };
  if (!isUuid(id)) return { ok: false, error: "Invalid request." };
  const { data: current, error: readError } = await s.supabase.from("manuscripts").select("revision, title, content, word_count").eq("id", id).single();
  if (readError || !current) return { ok: false, error: "That manuscript no longer exists." };
  const { error: keepError } = await s.supabase.from("manuscript_versions").insert({
    manuscript_id: id, revision: current.revision, title: current.title, content: current.content, word_count: current.word_count, kind: "restore", label: "Other session (before overwrite)",
  });
  if (keepError) return { ok: false, error: "Could not keep the other copy, so nothing was overwritten." };
  return saveManuscript(studyId, id, current.revision as number, title, content, { snapshot: true, label: "Kept this copy over another session" });
}

export async function loadLatest(id: string): Promise<{ title: string; content: Doc; revision: number } | { error: string }> {
  if (!isUuid(id)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("manuscripts").select("title, content, revision").eq("id", id).single();
  if (error || !data) return { error: "That manuscript no longer exists." };
  return { title: data.title as string, content: data.content as Doc, revision: data.revision as number };
}

export type VersionRow = { id: string; revision: number; kind: "auto" | "manual" | "restore"; label: string | null; word_count: number; created_at: string };

export async function listVersions(id: string): Promise<{ versions: VersionRow[] } | { error: string }> {
  if (!isUuid(id)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("manuscript_versions").select("id, revision, kind, label, word_count, created_at").eq("manuscript_id", id).order("created_at", { ascending: false }).limit(100);
  if (error) return { error: "Could not load the version history." };
  return { versions: (data ?? []) as VersionRow[] };
}

export async function getVersion(versionId: string): Promise<{ content: Doc; title: string } | { error: string }> {
  if (!isUuid(versionId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("manuscript_versions").select("content, title").eq("id", versionId).single();
  if (error || !data) return { error: "That version no longer exists." };
  return { content: data.content as Doc, title: data.title as string };
}

export async function restoreVersion(studyId: string, versionId: string, baseRevision: number): Promise<{ ok: true; revision: number; title: string; content: Doc } | { ok: false; error: string; conflict?: boolean }> {
  const s = await student(studyId);
  if ("error" in s) return { ok: false, error: s.error };
  if (!isUuid(versionId) || !Number.isInteger(baseRevision)) return { ok: false, error: "Invalid request." };
  const { data, error } = await s.supabase.rpc("restore_manuscript_version", { p_version_id: versionId, p_base_revision: baseRevision });
  if (error) return { ok: false, ...mapDbError(error.message) };
  const r = data as { revision: number; title: string; content: Doc };
  revalidatePath(`/studies/${studyId}/writing`);
  return { ok: true, revision: r.revision, title: r.title, content: r.content };
}

export async function setManuscriptStyle(id: string, styleId: string): Promise<{ error?: string }> {
  const s = await student();
  if ("error" in s) return s;
  if (!isUuid(id) || !STYLE_ID.test(styleId) || styleId.length > 120) return { error: "Invalid style." };
  const { error } = await s.supabase.from("manuscripts").update({ style_id: styleId }).eq("id", id);
  return error ? { error: "Could not save the style choice." } : {};
}

/** The journal the manuscript is written for, or null for none. Its citation style is saved separately, through setManuscriptStyle. */
export async function setManuscriptJournal(id: string, journalId: string | null): Promise<{ error?: string }> {
  const s = await student();
  if ("error" in s) return s;
  if (!isUuid(id) || (journalId !== null && !isJournalId(journalId) && journalId !== CUSTOM_JOURNAL_ID)) return { error: "Invalid journal." };
  const { error } = await s.supabase.from("manuscripts").update({ target_journal: journalId }).eq("id", id);
  return error ? { error: "Could not save the journal choice." } : {};
}

/** A journal that is not in the list, with the limits typed in from its instructions. Also makes it the manuscript's target journal. */
export async function setManuscriptCustomJournal(id: string, journal: unknown): Promise<{ error?: string }> {
  const s = await student();
  if ("error" in s) return s;
  if (!isUuid(id)) return { error: "Invalid request." };
  const parsed = CustomJournalSchema.safeParse(journal);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the journal's details." };
  const { error } = await s.supabase.from("manuscripts").update({ target_journal: CUSTOM_JOURNAL_ID, custom_journal: parsed.data }).eq("id", id);
  return error ? { error: "Could not save the journal. If this keeps happening, the database may need its latest update." } : {};
}

export async function deleteManuscript(studyId: string, id: string): Promise<{ error?: string }> {
  const s = await student(studyId);
  if ("error" in s) return s;
  if (!isUuid(id)) return { error: "Invalid request." };
  // Remove the manuscript's figures from storage first (best effort), then the manuscript and its history.
  const folder = `${s.userId}/${id}`;
  const { data: files } = await s.supabase.storage.from("manuscript-figures").list(folder, { limit: 200 });
  if (files?.length) await s.supabase.storage.from("manuscript-figures").remove(files.map((f) => `${folder}/${f.name}`));
  const { error } = await s.supabase.from("manuscripts").delete().eq("id", id);
  if (error) return { error: "Could not delete the manuscript." };
  revalidatePath(`/studies/${studyId}/writing`);
  revalidatePath("/writing");
  return {};
}

// --- Linked tables from Data Studio -----------------------------------------------------------------------------------------------

export type LinkableAnalysis = { id: string; title: string; method: string; dataset: string; version: number; createdAt: string; tables: string[] };
export type LinkedTableData = {
  title: string; columns: string[]; rows: (string | number | null)[][]; kinds?: string[]; notes?: string[]; analysisTitle: string; version: number;
  /** The saved result the table came from, and its position there: the newest re-run of the analysis that was linked. */
  analysisId?: string; tableIndex?: number;
  /** The dataset has a newer version than the one the result was computed on. */
  stale?: boolean;
};

/** Saved analyses of this study whose result tables can be placed in a manuscript. Read access is enough. */
export async function listLinkableTables(studyId: string): Promise<{ analyses?: LinkableAnalysis[]; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const { data, error } = await a.supabase.from("ds_analyses")
    .select("id, title, method, config, created_at, result, dataset_id, ds_datasets!inner(name, deleted_at), ds_versions!inner(version_no)")
    .eq("study_id", studyId).eq("status", "completed").is("ds_datasets.deleted_at", null).order("created_at", { ascending: false }).limit(200);
  if (error) return { error: "Could not load saved analyses." };
  return {
    // Re-runs of one analysis on newer data are listed once, as the newest run.
    analyses: newestOfEach(data ?? []).map((r) => {
      const res = r.result as { tables?: { title: string }[] } | null;
      const ds = r.ds_datasets as unknown as { name: string }, v = r.ds_versions as unknown as { version_no: number };
      return { id: r.id as string, title: r.title as string, method: r.method as string, dataset: ds?.name ?? "", version: v?.version_no ?? 0, createdAt: r.created_at as string, tables: (res?.tables ?? []).map((t) => t.title) };
    }).filter((x) => x.tables.length),
  };
}

export type LinkableChart = { id: string; title: string; kind: string; dataset: string; datasetId: string; createdAt: string; objectiveRef: string | null };

/** Saved Data Studio charts that can go into Writing as linked figures (plan PR 42). */
export async function listLinkableCharts(studyId: string): Promise<{ charts?: LinkableChart[]; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  // "*" so objective_ref comes along once its migration is pasted, and nothing breaks before.
  const { data, error } = await a.supabase.from("ds_charts").select("*, ds_datasets!inner(name, deleted_at)")
    .eq("study_id", studyId).is("ds_datasets.deleted_at", null).order("created_at", { ascending: false }).limit(200);
  if (error) return { error: "Could not load saved charts." };
  return {
    charts: (data ?? []).map((r) => ({
      id: r.id as string, title: r.title as string, kind: r.chart_type as string, dataset: (r.ds_datasets as unknown as { name: string })?.name ?? "",
      datasetId: r.dataset_id as string, createdAt: r.created_at as string, objectiveRef: (r as { objective_ref?: string | null }).objective_ref ?? null,
    })),
  };
}

/** A saved chart's settings, to draw it again on its dataset's current version. */
export async function getChartSource(studyId: string, chartId: string): Promise<{ chart?: { title: string; spec: unknown; datasetId: string }; error?: string }> {
  if (!isUuid(studyId) || !isUuid(chartId)) return { error: "Unknown chart." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const { data } = await a.supabase.from("ds_charts").select("title, spec, dataset_id, ds_datasets!inner(deleted_at)").eq("id", chartId).eq("study_id", studyId).is("ds_datasets.deleted_at", null).maybeSingle();
  if (!data) return { error: "That chart is no longer in Data Studio." };
  return { chart: { title: data.title as string, spec: data.spec, datasetId: data.dataset_id as string } };
}

/**
 * One result table of a saved analysis, exactly as stored. Formatting happens in the editor with the chosen reporting style.
 * When the analysis was re-run later on newer data (same dataset, method and settings), the newest run's table is returned instead,
 * with its id, so a linked table follows its analysis as linked figures follow their chart.
 */
export async function getLinkedTable(studyId: string, analysisId: string, tableIndex: number): Promise<{ table?: LinkedTableData; error?: string }> {
  if (!isUuid(studyId) || !isUuid(analysisId) || !Number.isInteger(tableIndex) || tableIndex < 0 || tableIndex > 50) return { error: "Unknown table." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const cols = "id, title, result, status, dataset_id, method, config, created_at, version_id, ds_versions!inner(version_no), ds_datasets!inner(current_version_id)";
  const { data: linked } = await a.supabase.from("ds_analyses").select(cols).eq("id", analysisId).eq("study_id", studyId).maybeSingle();
  let data = linked;
  if (linked) {
    const { data: later } = await a.supabase.from("ds_analyses").select(cols).eq("study_id", studyId).eq("dataset_id", linked.dataset_id).eq("method", linked.method)
      .eq("status", "completed").gt("created_at", linked.created_at).order("created_at", { ascending: false }).limit(50);
    const newer = (later ?? []).find((r) => sameAnalysis(r as AnalysisKey, linked as AnalysisKey));
    if (newer) data = newer;
  }
  const tables = (data?.result as { tables?: LinkedTableData[] } | null)?.tables ?? [];
  // The same table of the newer run: same position when the title matches, otherwise the table with that title. With no table of
  // that title, the table at the same position (a renamed table), and never some other table such as the first.
  const wanted = ((linked?.result as { tables?: { title: string }[] } | null)?.tables ?? [])[tableIndex]?.title;
  const byTitle = wanted === undefined ? -1 : tables.findIndex((t) => t.title === wanted);
  const index = tables[tableIndex]?.title === wanted || wanted === undefined ? tableIndex : byTitle >= 0 ? byTitle : tableIndex < tables.length ? tableIndex : -1;
  const t = index >= 0 ? tables[index] : undefined;
  if (!data || data.status !== "completed" || !t) return { error: "That analysis or table no longer exists in Data Studio." };
  return { table: { title: t.title, columns: t.columns, rows: t.rows, kinds: t.kinds, notes: t.notes, analysisTitle: data.title as string, version: (data.ds_versions as unknown as { version_no: number })?.version_no ?? 0, analysisId: data.id as string, tableIndex: index,
    stale: (data.ds_datasets as unknown as { current_version_id: string | null })?.current_version_id !== data.version_id } };
}

type AnalysisKey = { dataset_id: string; method: string; config: unknown };

/**
 * One chart of a saved analysis, for a linked figure saved from a result (Kaplan-Meier, ROC, forest plot and so on). Like a linked table,
 * it follows the newest run of the same analysis on the same dataset, and the chart with the same title in it.
 */
export async function getResultChart(studyId: string, analysisId: string, chartIndex: number, chartTitle?: string): Promise<{ chart?: { data: unknown; version: number; analysisTitle: string }; error?: string }> {
  if (!isUuid(studyId) || !isUuid(analysisId) || !Number.isInteger(chartIndex) || chartIndex < 0 || chartIndex > 50) return { error: "Unknown chart." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const cols = "id, title, result, status, dataset_id, method, config, created_at, ds_versions!inner(version_no)";
  const { data: linked } = await a.supabase.from("ds_analyses").select(cols).eq("id", analysisId).eq("study_id", studyId).maybeSingle();
  if (!linked) return { error: "That analysis is no longer in Data Studio." };
  let data = linked;
  const { data: later } = await a.supabase.from("ds_analyses").select(cols).eq("study_id", studyId).eq("dataset_id", linked.dataset_id).eq("method", linked.method)
    .eq("status", "completed").gt("created_at", linked.created_at).order("created_at", { ascending: false }).limit(50);
  const newer = (later ?? []).find((r) => sameAnalysis(r as AnalysisKey, linked as AnalysisKey));
  if (newer) data = newer;
  const charts = (data.result as { charts?: { title?: string }[] } | null)?.charts ?? [];
  const index = chartTitle && charts[chartIndex]?.title !== chartTitle ? charts.findIndex((c) => c.title === chartTitle) : chartIndex;
  const chart = index >= 0 ? charts[index] : undefined;
  if (data.status !== "completed" || !chart) return { error: "That chart is no longer in the analysis." };
  return { chart: { data: chart, version: (data.ds_versions as unknown as { version_no: number })?.version_no ?? 0, analysisTitle: data.title as string } };
}

// --- Protocol blocks ----------------------------------------------------------------------------------------------------------------

/**
 * The fields of the study's current protocol (the newest draft or registered version) that protocol blocks are worded from.
 * Read access is enough. Nothing is generated here: the editor words each block from these values (lib/writing/protocol-blocks.ts).
 */
export async function getProtocolSnapshot(studyId: string): Promise<{ snapshot?: ProtocolSnapshot; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const snapshot = await loadProtocolSnapshot(a.supabase, studyId);
  return snapshot ? { snapshot } : { error: "This study has no protocol yet. Fill in the Protocol tab first." };
}

// --- Adding a reference while citing -------------------------------------------------------------------------------------------------

/**
 * Adds a reference to the study by DOI or PubMed ID from inside the citation dialog, and returns its saved row so it can be cited
 * at once. The record is fetched from Crossref, OpenAlex or PubMed on the server (never from what the browser sent), and a record
 * the study already holds is returned instead of being added twice.
 */
export async function addReferenceForCitation(studyId: string, identifier: string): Promise<{ row?: RefRow & { id: string }; existed?: boolean; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const raw = String(identifier ?? "").trim().slice(0, 300);
  const doi = normalizeDoi(raw.replace(/^doi:\s*/i, ""));
  const pmid = !doi && /^(pmid:?\s*)?\d{1,9}$/i.test(raw) ? raw.replace(/\D/g, "") : null;
  if (!doi && !pmid) return { error: "Enter a DOI (10.xxxx/...) or a PubMed ID (digits only)." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const { saveWorksToStudy } = await import("@/app/literature/actions");
  const r = await saveWorksToStudy(studyId, [doi ? { doi } : { pmid: pmid! }]);
  if (r.error) return { error: r.error };
  if (r.failed.length) return { error: r.failed[0].reason };
  // Find the saved (or already present) row by its identifier.
  const q = a.supabase.from("study_references").select("*").eq("study_id", studyId).limit(1);
  const { data } = doi ? await q.ilike("doi", doi.replace(/[%_\\]/g, "\\$&")) : await q.eq("pmid", pmid!);
  const row = (data ?? [])[0] as (RefRow & { id: string }) | undefined;
  if (!row) return { error: r.skipped.length ? "This paper is already in the study under a slightly different record. Find it by title in the list." : "The reference was saved but could not be read back. Reload the page." };
  revalidatePath(`/studies/${studyId}/references`);
  return { row, existed: r.saved === 0 };
}

// --- Saving a paper found by Find support, so it can be cited ------------------------------------------------------------------------

/**
 * Saves a paper that Find support found in a public database, and returns its saved row so it can be cited at once. Only the paper's
 * identifiers are taken from the browser: the record is fetched again from its source on the server. A paper the project already
 * holds is returned instead of being added twice.
 */
export async function saveFoundWork(studyId: string, work: { title?: string; doi?: string; pmid?: string; openalexId?: string; epmcId?: string; s2Id?: string; source?: string }): Promise<{ row?: RefRow & { id: string }; existed?: boolean; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const item = { title: str(work?.title, 300), doi: str(work?.doi, 300), pmid: str(work?.pmid, 20), openalexId: str(work?.openalexId, 40), epmcId: str(work?.epmcId, 60), s2Id: str(work?.s2Id, 80), source: str(work?.source, 30) };
  if (!item.doi && !item.pmid && !item.openalexId && !item.epmcId && !item.s2Id) return { error: "This paper has no identifier to fetch it by, so it cannot be saved here. Find it in Find papers instead." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const { saveWorksToStudy } = await import("@/app/literature/actions");
  const r = await saveWorksToStudy(studyId, [item as Parameters<typeof saveWorksToStudy>[1][number]]);
  if (r.error) return { error: r.error };
  if (r.failed.length) return { error: r.failed[0].reason };
  const id = r.referenceIds?.[0];
  if (!id) return { error: "The paper could not be saved. Try again." };
  const { data } = await a.supabase.from("study_references").select("*").eq("study_id", studyId).eq("id", id).maybeSingle();
  if (!data) return { error: "The reference was saved but could not be read back. Reload the page." };
  revalidatePath(`/studies/${studyId}/references`);
  return { row: data as RefRow & { id: string }, existed: r.saved === 0 };
}

// --- Filling in missing abstracts ----------------------------------------------------------------------------------------------------

const ABSTRACT_BATCH = 15;

/**
 * Fetches abstracts for this project's saved references that have none, by DOI or PubMed ID, from Crossref, OpenAlex, PubMed and
 * Europe PMC (lib/literature/search.ts). Only an abstract a source supplies is stored; nothing is generated. At most 15 references
 * per run, so a large library is done in a few runs. References linked from a team library are not changed here.
 */
export async function fillMissingAbstracts(studyId: string, skipIds: string[] = []): Promise<{ filled?: number; checked?: number; remaining?: number; withoutId?: number; notFound?: string[]; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const { data, error } = await a.supabase.from("study_references").select("id, doi, pmid, abstract").eq("study_id", studyId).limit(2000);
  if (error) return { error: error.message };
  const missing = ((data ?? []) as { id: string; doi: string | null; pmid: string | null; abstract: string | null }[]).filter((r) => !r.abstract?.trim());
  // References already tried in this session that no source had an abstract for are not asked again.
  const skip = new Set((Array.isArray(skipIds) ? skipIds : []).filter((x) => typeof x === "string").slice(0, 2000));
  const fetchable = missing.filter((r) => !skip.has(r.id) && (normalizeDoi(r.doi) || (r.pmid && /^\d{1,9}$/.test(r.pmid))));
  const batch = fetchable.slice(0, ABSTRACT_BATCH);
  const withoutId = missing.filter((r) => !normalizeDoi(r.doi) && !(r.pmid && /^\d{1,9}$/.test(r.pmid))).length;
  if (!batch.length) return { filled: 0, checked: 0, remaining: 0, withoutId, notFound: [] };
  const { fetchVerifiedWorks } = await import("@/lib/literature/search");
  let outcomes;
  try {
    outcomes = await fetchVerifiedWorks(batch.map((r) => ({ doi: normalizeDoi(r.doi) ?? undefined, pmid: r.pmid ?? undefined })));
  } catch {
    return { error: "The sources could not be reached. Try again." };
  }
  let filled = 0;
  const notFound: string[] = [];
  for (const [i, r] of batch.entries()) {
    const abstract = outcomes[i]?.work?.abstract?.trim();
    if (!abstract) { notFound.push(r.id); continue; }
    const { error: upErr } = await a.supabase.from("study_references").update({ abstract: abstract.slice(0, 20000) }).eq("id", r.id).eq("study_id", studyId);
    if (!upErr) filled++;
  }
  if (filled) revalidatePath(`/studies/${studyId}/references`);
  return { filled, checked: batch.length, remaining: fetchable.length - batch.length, withoutId, notFound };
}

export type ObjectiveResults = {
  objectives: ObjectiveOption[];
  basis: { version: number; basis: "approved" | "registered" | "draft" } | null;
  /** key: the analysis's re-run series (same dataset, method and settings); runIds: every run of it, newest included. */
  analyses: { id: string; title: string; objectiveRef: string | null; tables: string[]; key: string; runIds: string[] }[];
  charts: { id: string; title: string; objectiveRef: string | null }[];
};

/** A short, stable name for an analysis's series of re-runs: the same dataset, method and settings. */
const seriesKey = (r: { dataset_id: string; method: string; config: unknown }) => textHash(`${r.dataset_id}|${r.method}|${stableJson(r.config)}`);

/** The protocol's objectives and the saved results linked to each, for placing results by objective (plan PR 43). */
export async function resultsByObjective(studyId: string): Promise<ObjectiveResults | { error: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const [report, analyses, charts] = await Promise.all([
    loadReportProtocol(a.supabase, studyId),
    a.supabase.from("ds_analyses").select("*, ds_datasets!inner(deleted_at)").eq("study_id", studyId).eq("status", "completed").is("ds_datasets.deleted_at", null).order("created_at").limit(300),
    listLinkableCharts(studyId),
  ]);
  const objectives = report ? objectiveOptions((report.snapshot.objectives ?? []) as unknown as LinkableObjective[], objectiveLabels(report.snapshot.study_design ?? "")) : [];
  const rows = (analyses.data ?? []) as (Record<string, unknown> & { id: string; dataset_id: string; method: string; config: unknown; created_at: string })[];
  const runs = new Map<string, string[]>();
  for (const r of rows) { const k = seriesKey(r); runs.set(k, [...(runs.get(k) ?? []), r.id]); }
  return {
    objectives,
    basis: report ? { version: report.snapshot.version, basis: report.basis } : null,
    // A result re-run on newer data replaces the older run here, so each objective lists each analysis once.
    analyses: newestOfEach(rows).map((r) => ({
      id: r.id as string, title: r.title as string, objectiveRef: (r as { objective_ref?: string | null }).objective_ref ?? null,
      tables: (((r.result as { tables?: { title: string }[] } | null)?.tables) ?? []).map((t) => t.title),
      key: seriesKey(r), runIds: runs.get(seriesKey(r)) ?? [r.id as string],
    })).filter((x) => x.tables.length),
    charts: (charts.charts ?? []).map((c) => ({ id: c.id, title: c.title, objectiveRef: c.objectiveRef })),
  };
}

/** The final report's content, for the Amendments and deviations section (plan PR 43: the Final report folds into the dissertation). */
export async function amendmentsAndDeviations(studyId: string): Promise<{ nodes?: DocNode[]; error?: string }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const [report, { data: study }, { data: amendments }, { data: deviations }] = await Promise.all([
    loadReportProtocol(a.supabase, studyId),
    a.supabase.from("studies").select("current_enrollment").eq("id", studyId).maybeSingle(),
    a.supabase.from("amendments").select("reason, created_at").eq("study_id", studyId).order("created_at"),
    a.supabase.from("deviations").select("category, description, occurred_at, impact_assessment").eq("study_id", studyId).order("occurred_at"),
  ]);
  const planned = Number((report?.snapshot as { calculated_sample_size?: number | null } | undefined)?.calculated_sample_size) || null;
  return {
    nodes: buildAmendments({
      plannedSampleSize: planned, enrolled: Number(study?.current_enrollment) || null, protocolVersion: report?.snapshot.version ?? null,
      amendments: (amendments ?? []) as { reason: string; created_at: string }[],
      deviations: (deviations ?? []) as { category: string; description: string; occurred_at: string; impact_assessment: string | null }[],
    }),
  };
}

export type CutResult = { id?: string; error?: string; parts?: { title: string; words: number }[]; total?: number; target?: number | null; leftOut?: string[] };

/**
 * Manuscript from the report (plan PR 44): a new article in a journal template, each main heading filled with the matching chapter
 * of the dissertation or report. Linked tables and figures stay linked; figures are copied so the article has its own.
 */
export async function createManuscriptFromReport(studyId: string, sourceId: string, template: string, title: string): Promise<CutResult> {
  const s = await student(studyId);
  if ("error" in s) return s;
  if (!isUuid(studyId) || !isUuid(sourceId)) return { error: "Unknown document." };
  if (!isTemplateId(template) || isReportTemplate(template) || ["blank", "protocol", "literature_review"].includes(template)) return { error: "Choose a journal article template." };
  const t = cleanTitle(title);
  if (!t) return { error: "Give the manuscript a title (up to 200 characters)." };
  const { data: src } = await s.supabase.from("manuscripts").select("id, content, style_id").eq("id", sourceId).eq("study_id", studyId).maybeSingle();
  if (!src) return { error: "That dissertation or report no longer exists." };
  let source: Doc;
  try { source = validateDoc(src.content); } catch { return { error: "That document could not be read." }; }
  const cut = cutArticle(source, getTemplate(template).sections);

  const start = buildTemplateDoc(template);
  const row: Record<string, unknown> = { study_id: studyId, title: t, template, style_id: (src.style_id as string) || "apa", content: start, word_count: 0, created_by: s.userId };
  let { data: made, error } = await s.supabase.from("manuscripts").insert({ ...row, source_manuscript_id: sourceId }).select("id, revision").single();
  if (error && /source_manuscript_id/.test(error.message)) ({ data: made, error } = await s.supabase.from("manuscripts").insert(row).select("id, revision").single());
  if (error || !made) return { error: "Could not create the manuscript. Check that you can edit this project." };
  const newId = made.id as string;

  const moved = moveFigures(cut.doc, sourceId, newId);
  if (moved.copies.length) {
    const store = createAdminClient().storage.from("manuscript-figures");
    for (const c of moved.copies) await store.copy(c.from, c.to).catch(() => undefined);
  }
  const saved = await saveManuscript(studyId, newId, Number(made.revision) || 1, t, moved.doc);
  if (!saved.ok) return { id: newId, error: `The manuscript was created, but the chapters could not be copied in: ${saved.error}` };
  revalidatePath(`/studies/${studyId}/writing`);
  const parts = partWords(moved.doc);
  return { id: newId, parts, total: parts.reduce((n, p) => n + p.words, 0), target: getTemplate(template).wordTarget ?? null, leftOut: cut.leftOut };
}

/** The case report consent checkbox (plan PR 44): the author's record that the patient gave written consent for publication. */
export async function setCaseConsent(studyId: string, confirmed: boolean): Promise<{ error?: string; at?: string | null }> {
  if (!isUuid(studyId)) return { error: "Unknown study." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const at = confirmed ? new Date().toISOString() : null;
  const { error } = await createAdminClient().from("studies").update({ case_consent_confirmed_at: at, case_consent_confirmed_by: confirmed ? a.userId : null }).eq("id", studyId);
  if (error) return { error: /case_consent/.test(error.message) ? "This needs a database update that is not in place yet." : "Could not save. Try again." };
  revalidatePath(`/studies/${studyId}/writing`);
  return { at };
}
