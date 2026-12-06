"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { broadcastSender, broadcastText, type BroadcastKind } from "@/lib/broadcast/compose";
import { dispatchBroadcasts, type DispatchResult } from "@/lib/broadcast/dispatch";
import { sendEmail } from "@/lib/email/send";

// Group email. Each action re-checks the administrator on the server and refuses read-only roles; the database functions check
// again, take the recipient snapshot, apply the limits and the shared Resend quota, and write the audit log (test copies, starting,
// stopping). Drafts are not audited; nothing is sent from a draft except a test copy to the administrator themself.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (x: number) => x.toLocaleString("en-GB");
const people = (x: number) => `${n(x)} ${x === 1 ? "person" : "people"}`;

function notConfigured(): never {
  throw new AdminActionError("Sending is not set up: add BROADCAST_FROM_EMAIL (for example ToProt <hello@toprot.org>) or SUPPORT_FROM_EMAIL, and RESEND_API_KEY, in Vercel and redeploy.");
}

export async function saveDraftAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  let goTo: string | null = null;
  const result = await runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "id") || null;
    if (id && !UUID.test(id)) throw new Error("bad id");
    const subject = text(f, "subject"); const body = text(f, "body"); const kind = text(f, "kind");
    if (!subject || subject.length > 200) throw new AdminActionError("Enter a subject of up to 200 characters.");
    if (!body || body.length > 20_000) throw new AdminActionError("Write a message of up to 20,000 characters.");
    if (kind !== "news" && kind !== "service") throw new AdminActionError("Choose whether this is product news or a service notice.");
    const type = text(f, "audience");
    let audience: Record<string, unknown>;
    if (type === "all") audience = { type: "all" };
    else if (type === "plan") audience = { type: "plan", plan: text(f, "plan") };
    else if (type === "users") {
      const users = [...new Set(f.getAll("user").map(String).filter((x) => UUID.test(x)))];
      if (users.length === 0) throw new AdminActionError("Tick at least one person, or choose everyone or a plan.");
      audience = { type: "users", users };
    } else throw new AdminActionError("Choose who gets the email.");
    const saved = await adminRpc<{ id: string }>(s, "admin_broadcast_save", { p_id: id, p_subject: subject, p_body: body, p_kind: kind, p_audience: audience, p_ip: await requestIp() });
    revalidatePath("/admin/email");
    goTo = `/admin/email/${saved.id}`;
    return "Draft saved.";
  });
  if (goTo && result.ok) redirect(goTo);
  return result;
}

export async function deleteDraftAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  const result = await runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "id");
    if (!UUID.test(id)) throw new Error("bad id");
    await adminRpc(s, "admin_broadcast_delete", { p_id: id, p_ip: await requestIp() });
    revalidatePath("/admin/email");
    return "Draft deleted.";
  });
  if (result.ok) redirect("/admin/email");
  return result;
}

export async function testAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "id");
    if (!UUID.test(id)) throw new Error("bad id");
    const sender = broadcastSender();
    if (!sender) notConfigured();
    const t = await adminRpc<{ to: string; name: string | null; subject: string; body: string; kind: BroadcastKind }>(s, "admin_broadcast_test", { p_id: id, p_ip: await requestIp() });
    const r = await sendEmail({
      from: sender.from, ...(sender.replyTo ? { replyTo: sender.replyTo } : {}), to: t.to, subject: `[Test] ${t.subject}`,
      text: broadcastText({ body: t.body, kind: t.kind, name: t.name, token: null }),
    });
    await adminRpc(s, "admin_broadcast_test_done", { p_id: id, p_accepted: r.status === "provider_accepted" });
    revalidatePath(`/admin/email/${id}`);
    if (r.status === "not_configured") notConfigured();
    if (r.status !== "provider_accepted") throw new AdminActionError(`Test not sent: the email provider refused or could not be reached (${r.error}). Try again.`);
    return `Test sent to ${t.to}. The email provider accepted it. Check how it looks before sending to everyone.`;
  });
}

function progress(d: DispatchResult): string {
  if (d.notConfigured) return "Nothing went out yet: sending is not set up (BROADCAST_FROM_EMAIL or SUPPORT_FROM_EMAIL, and RESEND_API_KEY). The emails wait in the queue.";
  const parts = [`${people(d.sent)} handed to the email provider now`];
  if (d.failed) parts.push(`${n(d.failed)} refused`);
  if (d.retry) parts.push(`${n(d.retry)} to try again later`);
  return `${parts.join(", ")}.`;
}

export async function startAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "id");
    const expected = Number.parseInt(text(f, "expected"), 10);
    if (!UUID.test(id) || !Number.isFinite(expected)) throw new Error("bad input");
    if (f.get("confirm") !== "yes") throw new AdminActionError(`Tick the box to confirm sending to ${people(expected)}.`);
    if (!broadcastSender()) notConfigured();
    await adminRpc(s, "admin_broadcast_start", { p_id: id, p_expected: expected, p_ip: await requestIp() });
    revalidatePath("/admin/email");
    revalidatePath(`/admin/email/${id}`);
    // The send has started whatever happens next; a failure here only delays the first emails.
    let now: string;
    try { now = progress(await dispatchBroadcasts(s.db)); }
    catch (e) {
      console.error(JSON.stringify({ evt: "broadcast_dispatch_failed", err: e instanceof Error ? e.message.slice(0, 160) : "unknown" }));
      now = "The first emails could not be handed over just now; use \"Send more now\" or wait for the daily run.";
    }
    return `Sending started to ${people(expected)}. ${now} Anyone the daily email allowance holds back gets it automatically on the following days.`;
  });
}

export async function sendMoreAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "id");
    if (!UUID.test(id)) throw new Error("bad id");
    const d = await dispatchBroadcasts(s.db);
    revalidatePath("/admin/email");
    revalidatePath(`/admin/email/${id}`);
    if (!d.notConfigured && d.claimed === 0) return "Nothing more can go out now: today's or this month's email allowance is used up, or nobody is waiting.";
    return progress(d);
  });
}

export async function cancelAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = text(f, "id");
    if (!UUID.test(id)) throw new Error("bad id");
    const c = await adminRpc<{ cancelled: number }>(s, "admin_broadcast_cancel", { p_id: id, p_ip: await requestIp() });
    revalidatePath("/admin/email");
    revalidatePath(`/admin/email/${id}`);
    return `Stopped. ${people(c.cancelled)} still waiting will not get it. Emails already handed to the provider cannot be recalled.`;
  });
}
