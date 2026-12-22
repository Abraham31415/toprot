import { Bars, Kpi, KpiGrid, LineChart, Notice, PageTitle, RangeFilter, Section } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { num } from "@/lib/admin/format";
import { iso, loadReport } from "@/lib/admin/load";
import { parseRange } from "@/lib/admin/range";

export const metadata = { title: "Data collection" };
type Report = {
  counts: {
    questionnaires_saved: number; forms_published: number; forms_open_now: number; public_links_on_now: number; responses: number;
    responses_by_source: Record<string, number>; responses_changed: number; collection_projects: number; datasets_created: number;
    datasets_by_source: Record<string, number>; analyses_run: number; exports: number; exports_by_format: Record<string, number>;
  };
  top_methods: { method: string; runs: number }[];
  series: { day: string; responses: number; datasets: number; analyses: number }[];
};

const breakdown = (m: Record<string, number>) => Object.entries(m).map(([k, v]) => `${v} ${k}`).join(", ") || undefined;

// Data collection and Data Studio activity (reorganisation plan, PR 26). Counts only; no content is shown.
export default async function DataCollectionAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const range = parseRange(await searchParams);
  const r = await loadReport<Report>(s, "admin_data_collection", { p_from: iso(range.from), p_to: iso(range.to), p_tz: range.tz });
  const setupNote = r.error && /not installed/.test(r.error) ? "Apply the migration 20270124090000_admin_data_collection.sql, then reload." : r.error;
  return (
    <>
      <PageTitle title="Data collection" lead="Questionnaires, forms, responses and Data Studio use. Counts only: no questions, answers or data are shown." />
      <RangeFilter range={range} base="/admin/data-collection" />
      {r.error && <Notice tone="danger">{setupNote}</Notice>}
      {r.data && (() => {
        const c = r.data.counts;
        return (
          <>
            <Section title="Data collection" lead={`${range.label} (${range.tz}).`}>
              <KpiGrid>
                <Kpi label="Questionnaire versions saved" value={num(c.questionnaires_saved)} />
                <Kpi label="Forms published" value={num(c.forms_published)} note={`${num(c.forms_open_now)} open now, ${num(c.public_links_on_now)} with a public link`} />
                <Kpi label="Responses" value={num(c.responses)} note={breakdown(c.responses_by_source)} />
                <Kpi label="Responses edited, flagged or voided" value={num(c.responses_changed)} />
                <Kpi label="Data collection projects" value={num(c.collection_projects)} note="Outside a research project" />
              </KpiGrid>
            </Section>
            <Section title="Data Studio">
              <KpiGrid>
                <Kpi label="Datasets created" value={num(c.datasets_created)} note={breakdown(c.datasets_by_source)} />
                <Kpi label="Analyses run" value={num(c.analyses_run)} />
                <Kpi label="Exports" value={num(c.exports)} note={breakdown(c.exports_by_format)} />
              </KpiGrid>
            </Section>
            <Section title="Trends">
              <LineChart title="Responses, datasets and analyses by day" labels={r.data.series.map((x) => x.day.slice(5))} series={[
                { name: "Responses", values: r.data.series.map((x) => Number(x.responses)), color: "primary" },
                { name: "Datasets", values: r.data.series.map((x) => Number(x.datasets)), color: "teal" },
                { name: "Analyses", values: r.data.series.map((x) => Number(x.analyses)), color: "navy" },
              ]} />
            </Section>
            <Section title="Most used analysis methods"><Bars rows={r.data.top_methods.map((m) => ({ label: m.method, value: Number(m.runs) }))} /></Section>
          </>
        );
      })()}
    </>
  );
}
