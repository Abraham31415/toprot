"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { docMime } from "@/lib/cloud/documents";

// Project documents (plan PR 37): register, upload with the person's own session, then finalize; download by short-lived link.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function docError(msg: string | undefined): string {
  if (!msg) return "Something went wrong. Try again.";
  if (msg.includes("storage_full")) return "Your storage is full. Delete documents or datasets you no longer need, or move to a larger plan.";
  if (msg.includes("unsupported_type")) return "That file type is not allowed here.";
  if (msg.includes("invalid_document")) return "That file is empty or larger than 25 MB.";
  if (msg.includes("rate_limited")) return "Too many uploads in the last hour. Try again later.";
  if (msg.includes("not_allowed")) return "Only the project's owner and editors can do that.";
  if (msg.includes("upload_missing")) return "The upload did not finish. Try again.";
  if (/function .* does not exist|relation .* does not exist|project_doc/.test(msg)) return "Project documents need a database update that is not in place yet.";
  return "Something went wrong. Try again.";
}

async function me() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { supabase, id: user.id } : null;
}

export async function registerProjectDocument(studyId: string, name: string, size: number, source: "upload" | "google" | "microsoft", cloudId: string | null): Promise<{ error?: string; id?: string; path?: string; mime?: string }> {
  const u = await me();
  if (!u) return { error: "Sign in again to continue." };
  if (!UUID.test(studyId)) return { error: "Unknown project." };
  const mime = docMime(name);
  if (!mime) return { error: "That file type is not allowed here. Use PDF, Word, Excel, PowerPoint, CSV, text, RTF, PNG or JPEG." };
  const { data, error } = await createAdminClient().rpc("project_doc_register", { p_actor: u.id, p_study: studyId, p_name: name.slice(0, 200), p_mime: mime, p_size: Math.floor(size), p_source: source, p_cloud_id: cloudId });
  if (error) return { error: docError(error.message) };
  const d = data as { id: string; path: string };
  return { id: d.id, path: d.path, mime };
}

export async function finalizeProjectDocument(studyId: string, docId: string): Promise<{ error?: string }> {
  const u = await me();
  if (!u) return { error: "Sign in again to continue." };
  if (!UUID.test(docId)) return { error: "Unknown document." };
  const { error } = await createAdminClient().rpc("project_doc_finalize", { p_actor: u.id, p_doc: docId });
  if (error) return { error: docError(error.message) };
  revalidatePath(`/studies/${studyId}/documents`);
  return {};
}

export async function deleteProjectDocument(studyId: string, docId: string): Promise<{ error?: string }> {
  const u = await me();
  if (!u) return { error: "Sign in again to continue." };
  if (!UUID.test(docId)) return { error: "Unknown document." };
  const db = createAdminClient();
  const { data, error } = await db.rpc("project_doc_delete", { p_actor: u.id, p_doc: docId });
  if (error) return { error: docError(error.message) };
  if (typeof data === "string") await db.storage.from("project-documents").remove([data]).catch(() => undefined);
  revalidatePath(`/studies/${studyId}/documents`);
  return {};
}

/** A one-minute link to a document. Access is checked on the person's own session first. */
export async function projectDocumentUrl(docId: string, download = true): Promise<{ error?: string; url?: string }> {
  const u = await me();
  if (!u) return { error: "Sign in again to continue." };
  if (!UUID.test(docId)) return { error: "Unknown document." };
  const { data: visible } = await u.supabase.from("project_documents").select("id").eq("id", docId).maybeSingle();
  if (!visible) return { error: "You do not have access to that document." };
  const db = createAdminClient();
  const { data: row } = await db.from("project_documents").select("storage_path, name").eq("id", docId).eq("status", "ready").is("deleted_at", null).maybeSingle();
  if (!row) return { error: "That document is no longer available." };
  const { data, error } = await db.storage.from("project-documents").createSignedUrl(row.storage_path as string, 60, download ? { download: row.name as string } : undefined);
  if (error || !data) return { error: "Could not prepare the download. Try again." };
  return { url: data.signedUrl };
}
