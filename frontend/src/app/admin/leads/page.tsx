import Link from "next/link";
import { Download } from "lucide-react";
import { Bars, Kpi, KpiGrid, Notice, PageTitle, Pager, Section, Table, inputCls } from "@/components/admin/ui";
import { ContactBadge, LeadTabs, PriorityBadge } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { num, pct } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { BLOCK_REASONS, POSITIONS, PRIORITIES, type Position, type Priority } from "@/lib/leads/types";

export const metadata = { title: "Leads" };
const PAGE = 25;
const VIEWS = [["all", "All"], ["qualified", "Qualified"], ["eligible", "Can be contacted"], ["blocked", "Waiting or blocked"], ["excluded", "Excluded"]] as const;

type Overview = {
  target: number; total: number; qualified: number; high: number; verified: number; eligible: number; excluded: number; suppressed_addresses: number;
  blocked: Record<string, number>;
  by_country: { key: string; total: number; qualified: number }[]; by_position: { key: string; total: number; qualified: number }[];
  by_discipline: { key: string; total: number; qualified: number }[];
};
type Row = { id: string; email: string; full_name: string | null; institution: string | null; country: string | null; position: Position; discipline: string | null;
  score: number; priority: Priority; source: string; block_reason: string | null };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : "all";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const q = (sp.q ?? "").slice(0, 100);
  const country = /^[A-Za-z]{2}$/.test(sp.country ?? "") ? sp.country!.toUpperCase() : "";
  const position = sp.position && sp.position in POSITIONS ? sp.position : "";
  const priority = sp.priority && sp.priority in PRIORITIES ? sp.priority : "";
  const discipline = (sp.discipline ?? "").slice(0, 100);

  const [o, r] = await Promise.all([
    loadReport<Overview>(s, "admin_leads_overview"),
    loadReport<{ total: number; rows: Row[] }>(s, "admin_leads_page", {
      p_search: q || null, p_country: country || null, p_position: position || null, p_discipline: discipline || null, p_priority: priority || null,
      p_view: view, p_source: null, p_limit: PAGE, p_offset: (page - 1) * PAGE,
    }),
  ]);
  const keep = { ...(q ? { q } : {}), ...(country ? { country } : {}), ...(position ? { position } : {}), ...(priority ? { priority } : {}), ...(discipline ? { discipline } : {}), ...(view !== "all" ? { view } : {}) };
  const href = (over: Record<string, string>) => `/admin/leads?${new URLSearchParams({ ...keep, ...over }).toString()}`;
  const label = (k: string) => (k in POSITIONS ? POSITIONS[k as Position] : k);

  return (
    <>
      <PageTitle title="Leads" lead="Prospects from lawful sources, scored for how well ToProt fits them."
        actions={<Link href="/admin/export/leads" className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium hover:border-primary"><Download className="h-4 w-4" aria-hidden="true" />Export contactable</Link>} />
      <LeadTabs current="/admin/leads" />
      <Hint className="mt-3">
        <p>Qualified means a score of 60 or more and nothing in the way of lawful contact except address verification: active, not suppressed, not already a ToProt user, and a legal basis that is allowed in the country and recorded. Only qualified leads count toward the target.</p>
        <p>A lead can be contacted only when its legal basis is allowed in its country, consent has a date when consent is the basis, the score is at least 40 and the address has been verified. Address verification is added in the next stage, so for now no lead can be contacted.</p>
        <p>Scores use verified facts fully, facts reported by the source at half weight, and never facts inferred by software.</p>
      </Hint>

      {o.error && <Notice tone={o.setup ? "setup" : "danger"}>{o.setup ? "The lead tables are not installed. Apply the migration 20270102090000_lead_engine.sql, then reload." : o.error}</Notice>}
      {o.data && (
        <>
          <div className="mt-4">
            <KpiGrid cols={5}>
              <Kpi label="Qualified" value={num(o.data.qualified)} note={`${pct(o.data.qualified, o.data.target, 0)} of the ${num(o.data.target)} target`} />
              <Kpi label="High priority" value={num(o.data.high)} />
              <Kpi label="All prospects" value={num(o.data.total)} note={`${num(o.data.excluded)} excluded`} />
              <Kpi label="Verified addresses" value={num(o.data.verified)} />
              <Kpi label="Can be contacted" value={num(o.data.eligible)} />
            </KpiGrid>
          </div>
          {o.data.total > 0 && (
            <div className="grid gap-x-8 lg:grid-cols-2">
              <Section title="Why active leads cannot be contacted yet">
                <Bars rows={Object.entries(o.data.blocked).map(([k, v]) => ({ label: BLOCK_REASONS[k] ?? k, value: v }))} />
              </Section>
              <Section title="Qualified by role">
                <Bars rows={o.data.by_position.map((x) => ({ label: label(x.key), value: x.qualified, note: `${num(x.total)} in all` }))} />
              </Section>
              <Section title="Qualified by country">
                <Bars rows={o.data.by_country.map((x) => ({ label: x.key, value: x.qualified, note: `${num(x.total)} in all` }))} />
              </Section>
              <Section title="Qualified by discipline">
                <Bars rows={o.data.by_discipline.map((x) => ({ label: x.key, value: x.qualified, note: `${num(x.total)} in all` }))} />
              </Section>
            </div>
          )}
        </>
      )}

      <Section title="Prospects">
        <form action="/admin/leads" method="get" role="search" className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <label className="sr-only" htmlFor="lead-q">Search</label>
          <input id="lead-q" name="q" defaultValue={q} placeholder="Name, email or institution" className={`${inputCls} sm:col-span-2`} />
          <label className="sr-only" htmlFor="lead-country">Country code</label>
          <input id="lead-country" name="country" defaultValue={country} placeholder="Country (UG)" maxLength={2} className={`${inputCls} uppercase`} />
          <label className="sr-only" htmlFor="lead-position">Role</label>
          <select id="lead-position" name="position" defaultValue={position} className={inputCls}>
            <option value="">Any role</option>{Object.entries(POSITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="sr-only" htmlFor="lead-discipline">Discipline</label>
          <input id="lead-discipline" name="discipline" defaultValue={discipline} placeholder="Discipline" className={inputCls} />
          <label className="sr-only" htmlFor="lead-priority">Score</label>
          <select id="lead-priority" name="priority" defaultValue={priority} className={inputCls}>
            <option value="">Any score</option>{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {view !== "all" && <input type="hidden" name="view" value={view} />}
          <button type="submit" className="h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium hover:border-primary">Filter</button>
        </form>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Show">
          {VIEWS.map(([k, v]) => <Link key={k} href={href({ view: k })} aria-current={view === k ? "true" : undefined} className={`rounded-full border px-3 py-1 text-xs font-medium ${view === k ? "border-primary bg-primary text-white" : "border-line-strong bg-surface text-ink hover:border-primary"}`}>{v}</Link>)}
        </div>
        {r.error && !o.error && <Notice tone="danger">{r.error}</Notice>}
        {r.data && (
          <div className="mt-3">
            <Table caption="Prospects" numeric={[1]} head={["Name and email", "Score", "Role", "Institution", "Contact"]}
              empty={o.data?.total === 0 ? "No prospects yet. Add a source, then import a CSV." : "No prospects match."}
              rows={r.data.rows.map((x) => [
                <Link key="n" href={`/admin/leads/${x.id}`} className="block min-w-0 font-medium text-primary hover:underline">{x.full_name || "(no name)"}<span className="block truncate text-xs font-normal text-ink-muted">{x.email}</span></Link>,
                <PriorityBadge key="s" priority={x.priority} score={x.score} />,
                <span key="r">{label(x.position)}{x.discipline && <span className="block text-xs text-ink-muted">{x.discipline}</span>}</span>,
                <span key="i">{x.institution ?? "-"}{x.country && <span className="block text-xs text-ink-muted">{x.country}</span>}</span>,
                <ContactBadge key="c" reason={x.block_reason} />,
              ])} />
            <Pager total={r.data.total} page={page} pageSize={PAGE} hrefFor={(p) => href({ page: String(p) })} />
          </div>
        )}
      </Section>
    </>
  );
}
