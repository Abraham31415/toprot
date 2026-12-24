"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { adminTimeZone } from "@/lib/admin/range";
import { sendSupportEmail, SupportNotConfigured, supportMailboxes } from "@/lib/support/outbound";
import {
  checkFile, cleanFileName, MAX_FILE_BYTES, MAX_FILES_PER_EMAIL, readyFiles, supabaseFileStore, SupportFileError, typeForName, ALLOWED_EXTENSIONS, type StoredFile,
} from "@/lib/support/files";

// Sending and filing support email. Each action re-checks the administrator on the server and refuses read-only roles; the database
// functions check again, apply the hourly sending limit and the Resend quota, and write the audit log.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

const NOT_SENT = {
  not_configured: "Not sent: email sending is not set up (RESEND_API_KEY). The message is saved in the conversation as not sent.",
  failed: "Not sent: the email provider refused or could not be reached. The message is saved in the conversation as failed; try again.",
} as const;

export async function sendAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  let goTo: string | null = null;
  const result = await runAdminAction(async () => {
    const s = await requireAdminWrite();
    const thread = text(f, "thread") || null;
    const body = text(f, "body");
    if (thread && !UUID.test(thread)) throw new Error("bad id");
    if (!body) throw new AdminActionError("Write a message first.");
    if (body.length > 20_000) throw new AdminActionError("The message is too long (20,000 characters at most).");
    let to: string | null = null; let subject: string | null = null; let from: string | null = null;
    if (!thread) {
      to = text(f, "to").toLowerCase(); subject = text(f, "subject"); from = text(f, "from").toLowerCase() || null;
      if (from && !supportMailboxes().includes(from)) throw new AdminActionError("Choose one of the sending addresses.");
      if (!EMAIL.test(to)) throw new AdminActionError("Enter one valid email address.");
      if (!subject || subject.length > 200) throw new AdminActionError("Enter a subject of up to 200 characters.");
    }
    const files = [...new Set(f.getAll("file").map((v) => String(v).trim().toLowerCase()).filter(Boolean))];
    if (files.some((x) => !UUID.test(x))) throw new Error("bad id");
    if (files.length > MAX_FILES_PER_EMAIL) throw new AdminActionError(`Attach at most ${MAX_FILES_PER_EMAIL} files to one email.`);
    const rpc = (fn: string, args: Record<string, unknown>) => adminRpc(s, fn, args);
    const store = supabaseFileStore(s.db);
    const ip = await requestIp();
    let out;
    try {
      if (files.length) await readyFiles(rpc, store, files, ip);
      out = await sendSupportEmail(rpc, { thread, to, subject, body, from, ip, files }, { tz: adminTimeZone(), store });
    } catch (e) {
      if (e instanceof SupportNotConfigured) throw new AdminActionError("Sending is not set up: add SUPPORT_FROM_EMAIL (for example ToProt Support <support@toprot.org>) in Vercel and redeploy.");
      if (e instanceof SupportFileError) throw new AdminActionError(e.message);
      throw e;
    }
    revalidatePath("/admin/inbox");
    revalidatePath(`/admin/inbox/${out.threadId}`);
    if (out.status !== "provider_accepted") throw new AdminActionError(out.fileError ? `Not sent: ${out.fileError} The message is saved in the conversation as failed.` : NOT_SENT[out.status]);
    if (!thread) goTo = `/admin/inbox/${out.threadId}`;
    return `Sent to ${out.to}. The email provider accepted it.`;
  });
  if (goTo && result.ok) redirect(goTo);
  return result;
}

const STATUS_DONE: Record<string, string> = { open: "Moved to Open.", closed: "Closed.", spam: "Marked as spam.", unread: "Marked as unread." };

export async function statusAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const thread = text(f, "thread"); const status = text(f, "status");
    if (!UUID.test(thread) || !(status in STATUS_DONE)) throw new Error("bad input");
    await adminRpc(s, "admin_support_set_status", { p_thread: thread, p_status: status, p_ip: await requestIp() });
    revalidatePath("/admin/inbox");
    revalidatePath(`/admin/inbox/${thread}`);
    return STATUS_DONE[status];
  });
}

// ---- Files for emails ---------------------------------------------------------------------------------------------------------
// The browser uploads straight to storage with a signed address (so the 4.5 MB request limit does not apply), then asks the server
// to check the file. Only a checked file can be attached.

export type UploadStart = { ok: true; id: string; path: string; token: string } | { ok: false; error: string };

export async function startFileUploadAction(input: { name: string; size: number }): Promise<UploadStart> {
  const r = await runAdminAction(async () => {
    const s = await requireAdminWrite();
    const name = cleanFileName(String(input?.name ?? ""));
    if (!name) throw new AdminActionError("Choose a file.");
    const type = typeForName(name);
    if (!type) throw new AdminActionError(`That kind of file cannot be attached. Use one of: ${ALLOWED_EXTENSIONS.join(", ")}.`);
    const size = Number(input?.size);
    if (!Number.isInteger(size) || size < 1 || size > MAX_FILE_BYTES) throw new AdminActionError("Files for emails can be up to 10 MB.");
    const row = await adminRpc<StoredFile>(s, "admin_support_file_create", { p_name: name, p_type: type, p_source: "console", p_size: size });
    const up = await supabaseFileStore(s.db).signedUpload(row.path).catch((e) => { throw new AdminActionError(e instanceof Error ? e.message : "No upload address."); });
    return JSON.stringify({ id: row.id, path: row.path, token: up.token });
  });
  return r.ok ? { ok: true, ...(JSON.parse(r.message) as { id: string; path: string; token: string }) } : r;
}

export async function finishFileUploadAction(id: string): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    if (!UUID.test(String(id))) throw new Error("bad id");
    const rows = await adminRpc<StoredFile[] | null>(s, "admin_support_files_get", { p_ids: [id] });
    const row = rows?.[0];
    if (!row) throw new AdminActionError("That file does not exist or has been removed.");
    try {
      const f = await checkFile((fn, args) => adminRpc(s, fn, args), supabaseFileStore(s.db), row, await requestIp());
      revalidatePath("/admin/inbox/files");
      return `Added ${f.name}. You can attach it to emails now.`;
    } catch (e) {
      if (e instanceof SupportFileError) throw new AdminActionError(e.message);
      throw e;
    }
  });
}

export async function deleteFileAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "file");
    if (!UUID.test(id)) throw new Error("bad id");
    const row = await adminRpc<StoredFile>(s, "admin_support_file_delete", { p_id: id, p_ip: await requestIp() });
    await supabaseFileStore(s.db).remove(row.path);
    revalidatePath("/admin/inbox/files");
    return `Removed ${row.name}. Emails already sent keep its name in the conversation.`;
  });
}
