import { Bars, Kpi, KpiGrid, LineChart, Notice, PageTitle, RangeFilter, Section, Table } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { date, num, pct, NA } from "@/lib/admin/format";
import { planLimitLabel, stageLabel } from "@/lib/admin/insights";
import { iso, loadReport } from "@/lib/admin/load";
import { parseRange } from "@/lib/admin/range";
import { AREA_LABELS, isArea } from "@/lib/analytics/areas";
import { LIMIT_LABELS, type LimitKey } from "@/lib/analytics/limits";

export const metadata = { title: "Engagement" };

type Engagement = {
  weekly_active: { week: string; active: number }[];
  cohorts: { week: string; registered: number; week1: number; week2: number; weeks3_4: number }[];
  first_project: { registered: number; made_project: number; same_day: number; median_days: number | null };
  stages: { stage: string; projects: number; quiet_30d: number; created_in_range: number }[];
  areas_since: string | null; areas: { area: string; views: number }[];
  limits_since: string | null; limit_hits: { limit: string; hits: number }[];
  limits_now: { limit: string; near: number; at: number }[];
  ai_failures: { feature: string; requests: number; failed: number; top_error: string | null }[];
};

const limitHitLabel = (k: string) => LIMIT_LABELS[k as LimitKey] ?? k;

// Totals across everyone: who keeps using ToProt, where projects stop, which areas are used and where people run into limits.
// No person, project or content is shown here; per-person figures are on each user's page.
export default async function EngagementPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const range = parseRange(await searchParams);
  const r = await loadReport<Engagement>(s, "admin_engagement", { p_from: iso(range.from), p_to: iso(range.to), p_tz: range.tz });
  const setup = r.error && /not installed/.test(r.error) ? "Apply the database update 20270325090000_admin_insights.sql, then reload." : r.error;
  const e = r.data;
  const wk = e?.weekly_active ?? [];
  const thisWeek = wk.at(-1)?.active ?? 0;
  const lastWeek = wk.at(-2)?.active ?? 0;

  return (
    <>
      <PageTitle title="Engagement" lead="Who keeps using ToProt, where projects stop, which areas are used and where people reach plan limits. Totals only." />
      <RangeFilter range={range} base="/admin/engagement" />
      {r.error && <Notice tone="danger">{setup}</Notice>}
      {e && (
        <>
          <Section title="Weekly active people" lead={`People with a recorded action in each week (${range.tz}), the last 12 weeks. Suspended accounts are left out.`}>
            <KpiGrid cols={3}>
              <Kpi label="This week so far" value={num(thisWeek)} />
              <Kpi label="Last week" value={num(lastWeek)} />
              <Kpi label="Average per week" value={wk.length ? num(Math.round(wk.reduce((n, w) => n + Number(w.active), 0) / wk.length)) : NA} note="Last 12 weeks" />
            </KpiGrid>
            <div className="mt-4"><LineChart title="Active people by week" labels={wk.map((w) => w.week.slice(5))} series={[{ name: "Active people", values: wk.map((w) => Number(w.active)), color: "primary" }]} /></div>
          </Section>

          <Section title="Coming back after sign-up" lead="People who registered in each of the last 8 weeks, and whether they did something in their first week and came back later.">
            <Table caption="Return after sign-up" numeric={[1, 2, 3, 4]} head={["Week registered", "Registered", "Active in week 1", "Back in week 2", "Back in weeks 3 to 4"]} empty="Nobody registered in the last 8 weeks."
              rows={e.cohorts.map((c) => [date(c.week), num(c.registered), `${num(c.week1)} (${pct(c.week1, c.registered, 0)})`, `${num(c.week2)} (${pct(c.week2, c.registered, 0)})`, `${num(c.weeks3_4)} (${pct(c.weeks3_4, c.registered, 0)})`])} />
            <p className="type-caption mt-2">Later columns are not complete for recent weeks: week 2 needs 14 days to pass, weeks 3 to 4 need 28.</p>
          </Section>

          <Section title="First project" lead={`People who registered in ${range.label.toLowerCase()}.`}>
            <KpiGrid>
              <Kpi label="Registered" value={num(e.first_project.registered)} />
              <Kpi label="Made a project" value={num(e.first_project.made_project)} note={pct(e.first_project.made_project, e.first_project.registered, 0)} />
              <Kpi label="Made one on the first day" value={num(e.first_project.same_day)} note={pct(e.first_project.same_day, e.first_project.registered, 0)} />
              <Kpi label="Median days to first project" value={e.first_project.median_days === null ? NA : String(e.first_project.median_days)} />
            </KpiGrid>
          </Section>

          <Section title="Where projects stop" lead="Current projects by the stage they are in now. Quiet means nothing recorded in the project for 30 days.">
            <Table caption="Projects by stage" numeric={[1, 2, 3]} head={["Stage", "Projects", "Quiet for 30 days", "Created in period"]} empty="No projects yet."
              rows={e.stages.map((x) => [stageLabel(x.stage), num(x.projects), `${num(x.quiet_30d)} (${pct(x.quiet_30d, x.projects, 0)})`, num(x.created_in_range)])} />
          </Section>

          <Section title="Workspace areas opened" lead="How often each area was opened by signed-in people. Only the area's name is counted, in a daily total with nobody attached.">
            {e.areas_since ? <Bars rows={e.areas.map((a) => ({ label: isArea(a.area) ? AREA_LABELS[a.area] : a.area, value: Number(a.views) }))} />
              : <Notice tone="warning">Nothing counted yet. Counting starts once this version is live.</Notice>}
            {e.areas_since && <p className="type-caption mt-2">Counted since {date(e.areas_since)}. Browsers that ask not to be tracked are not counted.</p>}
          </Section>

          <Section title="Plan limits" lead="How often people were stopped by a limit in the period, and how many people active in the last 90 days are close to one now.">
            <div className="grid gap-8 lg:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">Times a limit stopped someone</h3>
                {e.limits_since ? <div className="mt-2"><Bars rows={e.limit_hits.map((l) => ({ label: limitHitLabel(l.limit), value: Number(l.hits) }))} /></div>
                  : <p className="type-support mt-2">Nothing counted yet. Counting starts once this version is live.</p>}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ink">People near a limit now</h3>
                <div className="mt-2"><Table caption="People near a limit now" numeric={[1, 2]} head={["Limit", "Nearly full", "Full"]} empty="Nobody is near a limit."
                  rows={e.limits_now.filter((l) => l.near + l.at > 0).map((l) => [planLimitLabel(l.limit), num(l.near), num(l.at)])} /></div>
              </div>
            </div>
            <p className="type-caption mt-2">Nearly full means 90% used, or for AI credits 10% left. The Users list can show these people: filter by Near a plan limit.</p>
          </Section>

          <Section title="AI requests that failed" lead={`Features with at least one failed request in ${range.label.toLowerCase()}.`}>
            <Table caption="AI failures" numeric={[1, 2]} head={["Feature", "Requests", "Failed", "Most common error"]} empty="No failed AI requests in this period."
              rows={e.ai_failures.map((f) => [f.feature, num(f.requests), `${num(f.failed)} (${pct(f.failed, f.requests, 1)})`, f.top_error ?? "-"])} />
          </Section>
        </>
      )}
    </>
  );
}
