"use server";

import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { sendEmail } from "@/lib/email/send";
import { dispatchLifecycle } from "@/lib/lifecycle/dispatch";
import { ALWAYS, PLACEHOLDERS, renderLifecycle, sampleVars, unknownPlaceholders, type LifecycleKind } from "@/lib/lifecycle/render";
import { lifecycleSender } from "@/lib/lifecycle/sender";

// Automatic email. Each action re-checks the administrator on the server and refuses read-only roles; the database checks again
// and writes the audit log (changing the wording, switching an email on or off, test copies).

const KEY = /^[a-z][a-z_]{2,40}$/;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (x: number) => x.toLocaleString("en-GB");

function keyOf(f: FormData): string {
  const key = text(f, "key");
  if (!KEY.test(key) || !(key in PLACEHOLDERS)) throw new Error("bad key");
  return key;
}

function notConfigured(): never {
  throw new AdminActionError("Sending is not set up: add BROADCAST_FROM_EMAIL (for example ToProt <hello@toprot.org>) or SUPPORT_FROM_EMAIL, and RESEND_API_KEY, in Vercel and redeploy.");
}

export async function saveTemplateAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const key = keyOf(f);
    const subject = text(f, "subject"); const body = String(f.get("body") ?? "").replace(/\r\n?/g, "\n").trim();
    if (!subject || subject.length > 200) throw new AdminActionError("Enter a subject of up to 200 characters.");
    if (!body || body.length > 20_000) throw new AdminActionError("Write a message of up to 20,000 characters.");
    const bad = unknownPlaceholders(key, subject, body);
    if (bad.length) {
      const allowed = [...ALWAYS, ...PLACEHOLDERS[key]].map((p) => `{${p}}`).join(", ");
      throw new AdminActionError(`This email cannot fill ${bad.map((p) => `{${p}}`).join(", ")}. It can use ${allowed}. Nothing was saved.`);
    }
    await adminRpc(s, "admin_lifecycle_save", { p_key: key, p_subject: subject, p_body: body, p_ip: await requestIp() });
    revalidatePath(`/admin/automatic-email/${key}`);
    revalidatePath("/admin/automatic-email");
    return "Saved. The next emails use this wording.";
  });
}

export async function switchAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const key = keyOf(f);
    const on = text(f, "enabled") === "on";
    await adminRpc(s, "admin_lifecycle_switch", { p_key: key, p_enabled: on, p_ip: await requestIp() });
    revalidatePath(`/admin/automatic-email/${key}`);
    revalidatePath("/admin/automatic-email");
    return on
      ? "Switched on. It goes to each person when they qualify: at the daily run (07:13 UTC), right after onboarding or payment for the welcomes, or when you press \"Send due emails now\"."
      : "Switched off. Nobody gets this email until it is switched on again.";
  });
}

export async function testTemplateAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const key = keyOf(f);
    const sender = lifecycleSender(key);
    if (!sender) notConfigured();
    const t = await adminRpc<{ to: string; name: string | null; subject: string; body: string; kind: LifecycleKind; globals: Record<string, unknown> }>(s, "admin_lifecycle_test", { p_key: key, p_ip: await requestIp() });
    const m = renderLifecycle({ subject: t.subject, body: t.body, kind: t.kind, name: t.name, token: null, vars: sampleVars(), globals: t.globals });
    const r = await sendEmail({ from: sender.from, ...(sender.replyTo ? { replyTo: sender.replyTo } : {}), to: t.to, subject: `[Test] ${m.subject}`, text: m.text });
    await adminRpc(s, "admin_lifecycle_test_done", { p_accepted: r.status === "provider_accepted" });
    if (r.status === "not_configured") notConfigured();
    if (r.status !== "provider_accepted") throw new AdminActionError(`Test not sent: the email provider refused or could not be reached (${r.error}). Try again.`);
    return `Test sent to ${t.to}, with made-up numbers. The email provider accepted it.`;
  });
}

export async function runNowAction(): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const d = await dispatchLifecycle(s.db, {}, { limit: 50 });
    revalidatePath("/admin/automatic-email");
    if (d.notConfigured) notConfigured();
    if (d.claimed === 0) return "Nothing is due right now, or today's allowance for automatic email is used up.";
    const parts = [`${n(d.sent)} sent`];
    if (d.failed) parts.push(`${n(d.failed)} refused by the provider`);
    if (d.retry) parts.push(`${n(d.retry)} to try again later`);
    return `${parts.join(", ")}.`;
  });
}
