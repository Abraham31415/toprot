"use server";

import type { Framework } from "@/lib/protocol/framework";
import { currentFramework, type ProtocolSnapshot } from "@/lib/writing/protocol-blocks";
import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { FIGURE_PATH, countWords, validateDoc, type Doc } from "@/lib/writing/doc";
import { buildTemplateDoc } from "@/lib/writing/templates";
import { loadProtocolSnapshot } from "@/lib/writing/protocol-snapshot";
import { appendExtraAppendices, insertChapterTwo, insertFrameworkFigure } from "@/lib/writing/protocol-document";
import { cleanExtraAppendices } from "@/lib/protocol/extra-appendices";
import { cleanFrontMatter, supervisorLines } from "@/lib/protocol/front-matter";
import type { TitlePage } from "@/lib/writing/layout";

// The full protocol document (reorganisation plan, PR 14): the last step of the protocol builder fills a Writing document from the
// protocol, which the researcher edits in their own words and downloads as Word or PDF from Writing. No supervisor is needed.

/**
 * Builds the protocol document for the draft version and links it. Chapter two comes in from the literature review document, if
 * there is one. When the version already has a protocol document that still exists, that one is returned instead.
 * With `fresh`, a new document is built and linked even when there is one; the earlier one stays in Writing.
 * `framework`, when it has boxes, is drawn by the client and added as a picture (addFrameworkFigure). `titlePage` is the title page
 * from the protocol's front matter, which the client puts in the new document's page layout for Word and PDF.
 */
export async function buildProtocolDocument(studyId: string, versionId: string, fresh = false): Promise<{ id?: string; framework?: Framework | null; titlePage?: TitlePage; error?: string }> {
  if (!isUuid(studyId) || !isUuid(versionId)) return { error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const db = a.supabase;
  const { data: v } = await db.from("protocol_versions").select("*").eq("id", versionId).eq("study_id", studyId).maybeSingle();
  if (!v) return { error: "That protocol version was not found." };
  const version = v as {
    status: string; study_title?: string | null; principal_investigator_name?: string | null; protocol_document_id?: string | null;
    literature_review_id?: string | null; conceptual_framework?: { boxes?: unknown[] } | null; front_matter?: unknown; extra_appendices?: unknown;
  };
  if (!("protocol_document_id" in version)) return { error: "The protocol document cannot be built yet: the database update for it has not been applied." };
  if (version.protocol_document_id && !fresh) {
    const { data: existing } = await db.from("manuscripts").select("id").eq("id", version.protocol_document_id).maybeSingle();
    if (existing) return { id: existing.id as string };
  }
  if (version.status !== "draft") return { error: "This version is locked, so it can no longer be edited." };

  const { doc: content } = await assembleProtocol(db, studyId, version);
  // The study's title alone, as it shows on the title page.
  const title = (String(version.study_title ?? "").trim() || "Study protocol").slice(0, 200);
  const { data: ms, error } = await db.from("manuscripts")
    .insert({ study_id: studyId, title, template: "protocol", content, word_count: countWords(content), created_by: a.userId })
    .select("id").single();
  if (error || !ms) return { error: "Could not create the protocol document. Check that you can edit this project." };
  const id = ms.id as string;
  const { data: saved, error: linkError } = await db.rpc("save_protocol_section", {
    p_version: versionId, p_base: { protocol_document_id: version.protocol_document_id ?? null }, p_patch: { protocol_document_id: id },
  });
  if (linkError || (saved as { ok?: boolean } | null)?.ok === false) {
    await db.from("manuscripts").delete().eq("id", id);
    return { error: "Someone changed this protocol at the same time. Reload the page and try again." };
  }
  revalidatePath(`/studies/${studyId}/protocol`);
  revalidatePath(`/studies/${studyId}/writing`);
  // The picture shows each box's variable by its current name, even if the framework was not opened since a rename.
  const { data: vars } = await db.from("protocol_variables").select("variable_name, variable_slug, variable_type, role").eq("protocol_version_id", versionId);
  const fw = currentFramework({ conceptual_framework: version.conceptual_framework, variables: (vars ?? []) as ProtocolSnapshot["variables"] });
  return { id, framework: fw.boxes.length ? fw : null, titlePage: protocolTitlePage(version) };
}

type Db = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"];

/**
 * The protocol document's text as it would be built now: the template filled from the saved protocol, chapter two from the literature
 * review document, and the further appendices. Shared by the build and the live preview, so the preview shows what Build makes.
 */
async function assembleProtocol(db: Db, studyId: string, version: { literature_review_id?: string | null; extra_appendices?: unknown }): Promise<{ doc: Doc; snapshot: ProtocolSnapshot | null }> {
  const snapshot = await loadProtocolSnapshot(db, studyId);
  return { doc: await assembleDoc(db, studyId, version, snapshot), snapshot };
}

async function assembleDoc(db: Db, studyId: string, version: { literature_review_id?: string | null; extra_appendices?: unknown }, snapshot: ProtocolSnapshot | null): Promise<Doc> {
  let content: Doc = buildTemplateDoc("protocol", snapshot);
  if (version.literature_review_id) {
    const { data: review } = await db.from("manuscripts").select("content").eq("id", version.literature_review_id).eq("study_id", studyId).maybeSingle();
    if (review?.content) content = insertChapterTwo(content, review.content as Doc);
  }
  content = appendExtraAppendices(content, cleanExtraAppendices(version.extra_appendices));
  try { return validateDoc(content); } catch (e) {
    console.error("assembleProtocol: content did not validate", e);
    return buildTemplateDoc("protocol");
  }
}

/**
 * The live preview beside the protocol builder (plan: shorter path to the protocol): the document Build would make from what is saved
 * now. Reading only, so anyone who can open the project sees it; nothing is stored.
 */
export async function previewProtocolDocument(studyId: string, versionId: string): Promise<{ doc?: Doc; framework?: Framework | null; error?: string }> {
  if (!isUuid(studyId) || !isUuid(versionId)) return { error: "Invalid request." };
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  // Only the columns the preview needs; extra_appendices arrives with the full protocol document migration.
  const read = (cols: string) => a.supabase.from("protocol_versions").select(cols).eq("id", versionId).eq("study_id", studyId).maybeSingle();
  let { data: v, error } = await read("id, literature_review_id, extra_appendices");
  if (error) ({ data: v, error } = await read("id, literature_review_id"));
  if (error) ({ data: v, error } = await read("id"));
  if (error || !v) return { error: "That protocol version was not found." };
  const { doc, snapshot } = await assembleProtocol(a.supabase, studyId, v as { literature_review_id?: string | null; extra_appendices?: unknown });
  // The diagram, drawn by the preview under the Conceptual framework heading, as Build puts its picture there.
  const fw = snapshot ? currentFramework(snapshot) : null;
  return { doc, framework: fw?.boxes.length ? fw : null };
}

/** The title page from the protocol: the principal investigator, registration number, statement, supervisors, institution and date. */
function protocolTitlePage(v: { principal_investigator_name?: string | null; front_matter?: unknown }): TitlePage {
  const fm = cleanFrontMatter(v.front_matter);
  const tp: TitlePage = {};
  const author = String(v.principal_investigator_name ?? "").trim();
  if (author) tp.author = author.slice(0, 200);
  if (fm.registration_number) tp.registration = fm.registration_number;
  if (fm.statement) tp.statement = fm.statement.replace(/\s+/g, " ").slice(0, 500);
  const sup = supervisorLines(fm);
  if (sup.length) tp.supervisors = sup.join("\n");
  if (fm.institution) tp.institution = fm.institution;
  if (fm.date) tp.date = fm.date;
  return tp;
}

/** Puts the conceptual framework's picture, already uploaded by the browser into the document's own folder, under its heading. */
export async function addFrameworkFigure(studyId: string, documentId: string, path: string, width: number, height: number): Promise<{ error?: string }> {
  if (!isUuid(studyId) || !isUuid(documentId) || typeof path !== "string" || !FIGURE_PATH.test(path)) return { error: "Invalid request." };
  const [owner, folder] = path.split("/");
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  if (owner !== a.userId || folder !== documentId) return { error: "Invalid request." };
  const { data: ms } = await a.supabase.from("manuscripts").select("title, content, revision").eq("id", documentId).eq("study_id", studyId).maybeSingle();
  if (!ms) return { error: "That document was not found." };
  const w = Math.max(1, Math.min(20000, Math.round(width))), h = Math.max(1, Math.min(20000, Math.round(height)));
  const next = insertFrameworkFigure(ms.content as Doc, { path, width: w, height: h });
  if (!next) return {};
  let doc: Doc;
  try { doc = validateDoc(next, documentId); } catch { return { error: "The picture could not be added." }; }
  const { error } = await a.supabase.rpc("save_manuscript", {
    p_id: documentId, p_base_revision: ms.revision, p_title: ms.title, p_content: doc, p_word_count: countWords(doc), p_snapshot: false, p_label: null,
  });
  return error ? { error: "The picture could not be added. Add it from the conceptual framework's Download as an image." } : {};
}
