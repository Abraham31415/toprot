"use server";

import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult } from "@/lib/admin/auth";
import { hasReason } from "@/lib/admin/format";
import { LIMIT_AREAS, storedValue } from "@/lib/admin/plan-limits";

/**
 * Saves the changed limits of one plan in one area. Each changed value is a separate audit entry with the old and new value and the
 * reason (PR 27). Unchanged fields are left alone.
 */
export async function planLimitsAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const area = LIMIT_AREAS.find((a) => a.area === f.get("area"));
    const plan = String(f.get("plan") ?? "");
    if (!area || !/^[a-z0-9_]{1,40}$/.test(plan)) throw new AdminActionError("That plan limit cannot be changed here.");
    const reason = String(f.get("reason") ?? "").trim();
    if (!hasReason(reason)) throw new AdminActionError("Give a reason of at least 10 characters. It is saved in the audit log.");
    const changes: { column: string; value: number | null }[] = [];
    for (const field of area.fields) {
      const raw = String(f.get(field.column) ?? "");
      if (raw.trim() === String(f.get(`was_${field.column}`) ?? "").trim()) continue;
      const v = storedValue(field, raw);
      if ("error" in v) throw new AdminActionError(v.error);
      changes.push({ column: field.column, value: v.value });
    }
    if (!changes.length) return "Nothing changed.";
    const ip = await requestIp();
    for (const c of changes) await adminRpc(s, "admin_set_plan_limit", { p_area: area.area, p_plan: plan, p_column: c.column, p_value: c.value, p_reason: reason, p_ip: ip });
    revalidatePath("/admin/plan-limits");
    return `Saved ${changes.length} change${changes.length === 1 ? "" : "s"}.`;
  });
}

