import { Notice, PageTitle, Pager, Section, Table, inputCls } from "@/components/admin/ui";
import { CountryRuleForm, SourceForm, SuppressForm, type SourceOption } from "@/components/admin/lead-forms";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { date, num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { BASES, SOURCE_KINDS, type Basis } from "@/lib/leads/types";

export const metadata = { title: "Lead sources and rules" };
const PAGE = 50;
const REASONS: Record<string, string> = { unsubscribed: "Unsubscribed", bounced: "Bounced", complained: "Marked as spam", requested: "Asked not to be contacted", manual: "Other" };

type Source = SourceOption & { leads: number; created_at: string };
type Rule = { country: string; allowed_bases: string[]; note: string; leads: number; updated_at: string };
type Suppression = { email: string; reason: string; note: string | null; created_at: string };

export default async function LeadSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const q = (sp.q ?? "").slice(0, 100);
  const tz = adminTimeZone();
  const [src, rules, sup] = await Promise.all([
    loadReport<Source[]>(s, "admin_lead_sources"),
    loadReport<Rule[]>(s, "admin_lead_country_rules"),
    loadReport<{ total: number; rows: Suppression[] }>(s, "admin_suppressions", { p_search: q || null, p_limit: PAGE, p_offset: (page - 1) * PAGE }),
  ]);
  const write = s.role !== "viewer";
  const err = src.error ?? rules.error ?? sup.error;
  const setup = (!src.data && src.setup) || (!rules.data && rules.setup);

  return (
    <>
      <PageTitle title="Sources and rules" lead="Where contacts come from, which legal bases allow outreach in each country, and who must never be contacted." />
      <LeadTabs current="/admin/leads/settings" />
      {err && <Notice tone={setup ? "setup" : "danger"}>{setup ? "The lead tables are not installed. Apply the migration 20270102090000_lead_engine.sql, then reload." : err}</Notice>}

      <Section title="Sources">
        <Hint className="mb-3"><p>Every contact belongs to one source. Record how its contacts were obtained and on what terms; that note stays with every contact from it.</p></Hint>
        {src.data && (
          <Table caption="Sources" numeric={[3]} head={["Name", "Kind", "Usual basis", "Leads"]} empty="No sources yet."
            rows={src.data.map((x) => [
              <span key="n" className="font-medium">{x.name}<span className="block text-xs font-normal text-ink-muted">{x.terms_note}</span></span>,
              SOURCE_KINDS[x.kind] ?? x.kind, BASES[x.default_basis] ?? x.default_basis, num(x.leads),
            ])} />
        )}
        {write && <details className="mt-3 rounded-card border border-line bg-surface p-3"><summary className="cursor-pointer text-sm font-medium">Add a source</summary><div className="mt-3"><SourceForm /></div></details>}
      </Section>

      <Section title="Country rules">
        <Hint className="mb-3">
          <p>A country without a rule allows outreach only with recorded consent. Add a rule only when you have checked that country&rsquo;s privacy and electronic marketing law, and note what you relied on.</p>
        </Hint>
        {rules.data && (
          <Table caption="Country rules" numeric={[3]} head={["Country", "Outreach allowed on", "Why", "Leads"]} empty="No rules yet. Every country needs consent."
            rows={rules.data.map((x) => [
              <span key="c" className="font-medium">{x.country}</span>,
              x.allowed_bases.map((b) => BASES[b as Basis] ?? b).join(", "),
              <span key="w" className="text-xs">{x.note || "-"}<span className="block text-ink-muted">{date(x.updated_at, tz)}</span></span>,
              num(x.leads),
            ])} />
        )}
        {write && <details className="mt-3 rounded-card border border-line bg-surface p-3"><summary className="cursor-pointer text-sm font-medium">Add or change a rule</summary><p className="type-caption mt-2">Untick every basis to remove a rule.</p><div className="mt-3"><CountryRuleForm /></div></details>}
      </Section>

      <Section title="Suppression list">
        <Hint className="mb-3"><p>Addresses here never get outreach, even if they are imported again. They cannot be removed from the console.</p></Hint>
        <form action="/admin/leads/settings" method="get" role="search" className="mb-3 flex flex-wrap gap-2">
          <label htmlFor="sup-q" className="sr-only">Search addresses</label>
          <input id="sup-q" name="q" defaultValue={q} placeholder="Search addresses" className={`${inputCls} max-w-xs`} />
          <button type="submit" className="h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium hover:border-primary">Search</button>
        </form>
        {sup.data && (
          <>
            <Table caption="Suppressed addresses" head={["Address", "Reason", "Added"]} empty="No suppressed addresses."
              rows={sup.data.rows.map((x) => [<span key="e" className="break-all">{x.email}</span>, <span key="r">{REASONS[x.reason] ?? x.reason}{x.note && <span className="block text-xs text-ink-muted">{x.note}</span>}</span>, date(x.created_at, tz)])} />
            <Pager total={sup.data.total} page={page} pageSize={PAGE} hrefFor={(p) => `/admin/leads/settings?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) }).toString()}`} />
          </>
        )}
        {write && <details className="mt-3 rounded-card border border-line bg-surface p-3"><summary className="cursor-pointer text-sm font-medium">Suppress an address</summary><div className="mt-3"><SuppressForm /></div></details>}
      </Section>
    </>
  );
}
