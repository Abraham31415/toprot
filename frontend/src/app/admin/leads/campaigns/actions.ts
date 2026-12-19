"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { outreachSender } from "@/lib/outreach/compose";
import { dispatchOutreach } from "@/lib/outreach/dispatch";

// Outreach campaigns. Every action re-checks the administrator and refuses read-only roles; the database chooses the recipients
// (approved drafts, contactable leads never emailed before), checks each one again just before sending, applies the daily outreach
// limit and the quota reserve, and writes the audit log.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (x: number) => x.toLocaleString("en-GB");

function readyToSend() {
  const cfg = outreachSender();
  if (!cfg.ok) throw new AdminActionError(`Sending is not set up. Add ${cfg.missing.join(", ")} in Vercel and redeploy.`);
}

export async function createCampaignAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  let goTo: string | null = null;
  const result = await runAdminAction(async () => {
    const s = await requireAdminWrite();
    const name = String(f.get("name") ?? "").trim();
    const country = String(f.get("country") ?? "").trim().toUpperCase();
    if (!name || name.length > 120) throw new AdminActionError("Give the campaign a name of up to 120 characters.");
    if (country && !/^[A-Z]{2}$/.test(country)) throw new AdminActionError("Enter the country as a two-letter code, or leave it empty for all countries.");
    const id = await adminRpc<string>(s, "admin_outreach_campaign_create", { p_name: name, p_country: country || null, p_follow_up: f.get("follow_up") === "on", p_ip: await requestIp() });
    revalidatePath("/admin/leads/campaigns");
    goTo = `/admin/leads/campaigns/${id}`;
    return "Campaign created.";
  });
  if (goTo && result.ok) redirect(goTo);
  return result;
}

export async function startCampaignAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    readyToSend();
    const id = String(f.get("id") ?? ""); const expected = Number.parseInt(String(f.get("expected") ?? ""), 10);
    if (!UUID.test(id)) throw new AdminActionError("That campaign does not exist.");
    if (f.get("confirm") !== "on") throw new AdminActionError("Confirm that these emails may be sent.");
    if (!Number.isInteger(expected) || expected < 1) throw new AdminActionError("There is nobody to send to.");
    await adminRpc(s, "admin_outreach_campaign_start", { p_id: id, p_expected: expected, p_ip: await requestIp() });
    const r = await dispatchOutreach(s.db);
    revalidatePath(`/admin/leads/campaigns/${id}`); revalidatePath("/admin/leads/campaigns");
    return `Started for ${n(expected)} people. ${n(r.sent)} sent now${r.retry ? `, ${n(r.retry)} to retry` : ""}${r.failed ? `, ${n(r.failed)} failed` : ""}; the rest go out over the next days within the daily limit.`;
  });
}

export async function sendNowAction(prev: ActionResult | undefined): Promise<ActionResult> {
  void prev; // useActionState passes the last result; this action does not need it.
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    readyToSend();
    const r = await dispatchOutreach(s.db);
    revalidatePath("/admin/leads/campaigns");
    if (r.claimed === 0) return "Nothing is due now, or today's outreach limit is used up.";
    return `${n(r.sent)} sent${r.retry ? `, ${n(r.retry)} to retry` : ""}${r.failed ? `, ${n(r.failed)} failed` : ""}.`;
  });
}

export async function campaignStateAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const id = String(f.get("id") ?? ""); const action = String(f.get("action") ?? "");
    if (!UUID.test(id)) throw new AdminActionError("That campaign does not exist.");
    if (!["pause", "resume", "cancel"].includes(action)) throw new AdminActionError("Choose pause, resume or cancel.");
    const c = await adminRpc<{ first_queued: number; follow_up_queued: number }>(s, "admin_outreach_campaign_set", { p_id: id, p_action: action, p_ip: await requestIp() });
    revalidatePath(`/admin/leads/campaigns/${id}`); revalidatePath("/admin/leads/campaigns");
    if (action === "pause") return "Paused. Nothing more goes out until you resume.";
    if (action === "resume") return `Resumed. ${n(c.first_queued + c.follow_up_queued)} emails are waiting.`;
    return "Cancelled. Nobody still waiting will get an email.";
  });
}
