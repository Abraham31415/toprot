"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { adminTimeZone } from "@/lib/admin/range";
import { sendSupportEmail, SupportNotConfigured, supportMailboxes } from "@/lib/support/outbound";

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
    let out;
    try {
      out = await sendSupportEmail((fn, args) => adminRpc(s, fn, args), { thread, to, subject, body, from, ip: await requestIp() }, { tz: adminTimeZone() });
    } catch (e) {
      if (e instanceof SupportNotConfigured) throw new AdminActionError("Sending is not set up: add SUPPORT_FROM_EMAIL (for example ToProt Support <support@toprot.org>) in Vercel and redeploy.");
      throw e;
    }
    revalidatePath("/admin/inbox");
    revalidatePath(`/admin/inbox/${out.threadId}`);
    if (out.status !== "provider_accepted") throw new AdminActionError(NOT_SENT[out.status]);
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
