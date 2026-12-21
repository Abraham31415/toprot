import { PlanLimitsForm } from "@/components/admin/plan-limit-forms";
import { Notice, PageTitle, Section } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { loadReport } from "@/lib/admin/load";
import { LIMIT_AREAS, type LimitArea } from "@/lib/admin/plan-limits";

export const metadata = { title: "Plan limits" };

// Data collection, Data Studio and PDF library limits per plan, in one place (reorganisation plan, PR 27).
export default async function PlanLimitsPage() {
  const s = await requireAdmin();
  const r = await loadReport<Record<LimitArea, Record<string, unknown>[]>>(s, "admin_plan_limits");
  const readOnly = s.role === "viewer";
  return (
    <>
      <PageTitle title="Plan limits" lead="What each plan allows in data collection, Data Studio and the PDF library. Changes apply at once. Lowering a limit never deletes anything: it only stops new items until use is back under the limit." />
      {r.error && <Notice tone="danger">{/not installed/.test(r.error) ? "Apply the migration 20270125090000_admin_plan_limits.sql, then reload." : r.error}</Notice>}
      {readOnly && <Notice tone="warning">Your administrator role is read-only, so you can see the limits but not change them.</Notice>}
      {r.data && LIMIT_AREAS.map((a) => (
        <Section key={a.area} title={a.title}>
          <div className="grid gap-3 lg:grid-cols-2">
            {(r.data![a.area] ?? []).map((row) => (
              <PlanLimitsForm key={String(row.plan_key)} area={a.area} plan={String(row.plan_key)} fields={a.fields} row={row} disabled={readOnly} />
            ))}
          </div>
        </Section>
      ))}
    </>
  );
}
