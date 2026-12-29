"use server";

import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { parseSpend } from "@/lib/admin/ad-campaigns";

const LABEL = /^[a-z0-9 _.+%()-]{1,80}$/;

/** Saves what a campaign cost, typed by hand. A blank amount clears it. Each change is an audit entry. */
export async function adSpendAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const source = String(f.get("source") ?? "").trim().toLowerCase();
    const campaign = String(f.get("campaign") ?? "").trim().toLowerCase() || "(none)";
    if (!LABEL.test(source) || source === "(none)") throw new AdminActionError("Enter the source as it appears in the table, for example google.");
    if (!LABEL.test(campaign)) throw new AdminActionError("Enter the campaign as it appears in the table.");
    const spend = parseSpend(f.get("spend"));
    if ("error" in spend) throw new AdminActionError(spend.error);
    await adminRpc(s, "admin_set_ad_spend", { p_source: source, p_campaign: campaign, p_spend_usd: spend.value, p_ip: await requestIp() });
    revalidatePath("/admin/ad-campaigns");
    return spend.value === null ? `Cleared the spend for ${source} / ${campaign}.` : `Saved $${spend.value.toFixed(2)} for ${source} / ${campaign}.`;
  });
}
