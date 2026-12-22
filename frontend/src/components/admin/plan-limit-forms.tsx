"use client";

import { useActionState } from "react";
import { planLimitsAction } from "@/app/admin/plan-limits/actions";
import type { ActionResult } from "@/lib/admin/auth";
import { shownValue, type LimitField } from "@/lib/admin/plan-limits";
import { buttonCls, inputCls } from "./ui";

/** One plan's limits in one area. Changed fields are saved with one reason, each as its own audit entry. */
export function PlanLimitsForm({ area, plan, fields, row, disabled }: { area: string; plan: string; fields: LimitField[]; row: Record<string, unknown>; disabled: boolean }) {
  const [state, action, pending] = useActionState<ActionResult | undefined, FormData>(planLimitsAction, undefined);
  return (
    <form action={action} className="rounded-card border border-line bg-surface p-3">
      <input type="hidden" name="area" value={area} />
      <input type="hidden" name="plan" value={plan} />
      <p className="text-sm font-semibold capitalize text-ink">{plan}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {fields.map((f) => {
          const now = shownValue(f, row[f.column]);
          return (
            <label key={f.column} className="text-xs">
              <span className="block text-ink-muted">{f.label}</span>
              <input type="hidden" name={`was_${f.column}`} value={now} />
              {f.unit === "bool" ? (
                <select name={f.column} defaultValue={now} disabled={disabled} className={inputCls}><option value="1">Yes</option><option value="0">No</option></select>
              ) : (
                <input name={f.column} type="number" min={0} step={1} defaultValue={now} placeholder={f.nullable ? "No limit" : undefined} disabled={disabled} className={inputCls} />
              )}
            </label>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-xs"><span className="block text-ink-muted">Reason</span><input name="reason" required minLength={10} maxLength={500} disabled={disabled} placeholder="10+ characters, saved in the audit log" className={inputCls} /></label>
        <button type="submit" disabled={pending || disabled} className={buttonCls}>{pending ? "Saving..." : "Save"}</button>
      </div>
      {state && <p role={state.ok ? "status" : "alert"} className={`mt-1 text-xs ${state.ok ? "text-success-ink" : "text-danger-ink"}`}>{state.ok ? state.message : state.error}</p>}
    </form>
  );
}
