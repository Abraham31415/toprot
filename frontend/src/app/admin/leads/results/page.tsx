import Link from "next/link";
import { Kpi, KpiGrid, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { date, money, num, pct } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { campaignCost, costSummary, type LeadResults } from "@/lib/outreach/results";

export const metadata = { title: "Lead results" };
export const dynamic = "force-dynamic";

/** Small amounts keep four decimals so a few cents of Claude use do not show as $0.00. */
const usd = (x: number | null) => (x === null ? "Price not set" : money(x, "USD", x > 0 && x < 1 ? 4 : 2));

export default async function LeadResultsPage() {
  const s = await requireAdmin();
  const r = await loadReport<LeadResults>(s, "admin_lead_results");
  const tz = adminTimeZone();
  const d = r.data;
  const cost = d ? costSummary(d.costs, d.people.signed_up) : null;
  const unpriced = d ? Number(d.costs.email_price_usd) === 0 || Number(d.costs.check_price_usd) === 0 : false;

  return (
    <>
      <PageTitle title="Results" lead="Progress toward the target, who outreach brought in and what it cost." />
      <LeadTabs current="/admin/leads/results" />
      <Hint className="mt-3">
        <p>Someone counts as brought in when they register with the address a campaign wrote to, after it wrote, or when their sign-up came through the campaign&rsquo;s link. Nobody is counted twice, and emails carry no open or click tracking.</p>
        <p>Claude drafts are at their actual cost. Emails and mailbox checks use the prices you enter in Settings under Lead engine.</p>
      </Hint>
      {r.error && <Notice tone={r.setup ? "setup" : "danger"}>{r.setup ? "The results functions are not installed. Apply the migration 20270106090000_lead_results.sql, then reload." : r.error}</Notice>}
      {d && cost && (
        <>
          <Section title="Toward the target">
            <KpiGrid cols={4}>
              <Kpi label="Qualified" value={`${num(d.qualified)} of ${num(d.target)}`} note={pct(d.qualified, d.target, 0)} />
              <Kpi label="Can be contacted now" value={num(d.eligible)} />
              <Kpi label="Emailed" value={num(d.emailed)} />
              <Kpi label="Signed up" value={num(d.people.signed_up)} note={d.emailed ? `${pct(d.people.signed_up, d.emailed)} of emailed` : undefined} />
            </KpiGrid>
          </Section>

          <Section title="After the email">
            <KpiGrid cols={4}>
              <Kpi label="Signed up" value={num(d.people.signed_up)} />
              <Kpi label="Started research" value={num(d.people.active)} />
              <Kpi label="Created a project" value={num(d.people.with_project)} />
              <Kpi label="Paid" value={num(d.people.paid)} />
            </KpiGrid>
            <p className="type-caption mt-2">
              Of {num(d.emailed)} emailed: {num(d.replied)} replied, {num(d.unsubscribed)} unsubscribed ({pct(d.unsubscribed, d.emailed)}), {num(d.bounced)} bounced, {num(d.complained)} marked as spam.
            </p>
          </Section>

          <Section title="Cost">
            <KpiGrid cols={4}>
              <Kpi label="Claude drafts" value={usd(cost.drafts)} note={`${num(d.costs.drafts_written)} drafts`} />
              <Kpi label="Mailbox checks" value={usd(cost.checks)} note={`${num(d.costs.mailbox_checks)} checks`} estimate={cost.checks !== null && cost.checks > 0} />
              <Kpi label="Emails" value={usd(cost.emails)} note={`${num(d.costs.emails_sent)} sent`} estimate={cost.emails > 0} />
              <Kpi label="Per sign-up" value={cost.perSignUp === null ? "No sign-ups yet" : usd(cost.perSignUp)} note={`${usd(cost.total)} in all${cost.checks === null ? ", without checks" : ""}`} />
            </KpiGrid>
            {unpriced && <p className="type-caption mt-2">A price of 0 means not entered, or free (Resend&rsquo;s free plan). <Link href="/admin/settings" className="text-primary hover:underline">Settings</Link></p>}
          </Section>

          <Section title="Campaigns">
            <Table caption="Campaign results" numeric={[1, 2, 3, 4]} head={["Campaign", "Emailed", "Signed up", "Paid", "Cost per sign-up"]} empty="No campaign has started yet."
              rows={d.campaigns.map((c) => {
                const k = campaignCost(c.results);
                return [
                  <Link key="n" href={`/admin/leads/campaigns/${c.id}`} className="font-medium text-primary hover:underline">{c.name}<span className="block text-xs font-normal text-ink-muted">{date(c.started_at, tz)}</span></Link>,
                  num(c.results.emailed), num(c.results.signed_up), num(c.results.paid),
                  k.perSignUp === null ? "-" : usd(k.perSignUp),
                ];
              })} />
          </Section>
        </>
      )}
    </>
  );
}
