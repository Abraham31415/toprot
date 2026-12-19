import Link from "next/link";
import { Badge, Kpi, KpiGrid, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { NewCampaignForm, SendNowForm } from "@/components/admin/campaign-forms";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { date, num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { outreachSender } from "@/lib/outreach/compose";
import { STATUS, type Counts, type Room } from "@/lib/outreach/types";

export const metadata = { title: "Campaigns" };
export const dynamic = "force-dynamic";

type Row = { id: string; name: string; country: string | null; status: string; created_at: string; started_at: string | null; counts: Counts; audience: number | null };


export default async function CampaignsPage() {
  const s = await requireAdmin();
  const r = await loadReport<{ room: Room; rows: Row[] }>(s, "admin_outreach_campaigns");
  const cfg = outreachSender();
  const tz = adminTimeZone();
  const write = s.role !== "viewer";
  return (
    <>
      <PageTitle title="Campaigns" lead="Send approved drafts to contactable leads, a few each day." />
      <LeadTabs current="/admin/leads/campaigns" />
      <Hint className="mt-3">
        <p>A campaign sends each person&rsquo;s approved draft once, to leads that can be contacted and have never been emailed before. Each lead is checked again just before sending. The follow-up goes a week later unless they replied, unsubscribed, bounced or marked it as spam.</p>
        <p>Every email names the sender, gives ToProt&rsquo;s postal address and has an unsubscribe link (also one click in Gmail and Apple Mail). Unsubscribes, permanent bounces and spam complaints go on the suppression list for good.</p>
        <p>Outreach shares Resend&rsquo;s daily allowance with sign-in and support mail, so it stops at its own daily limit and always leaves a reserve for that mail. Both are in Settings as lead_outreach_daily_max and lead_outreach_reserve.</p>
      </Hint>
      {!cfg.ok && <Notice tone="setup" title="Sending is not set up">Add {cfg.missing.join(", ")} in Vercel and redeploy. Campaigns can be prepared meanwhile.</Notice>}
      {r.error && <Notice tone={r.setup ? "setup" : "danger"}>{r.setup ? "The campaign functions are not installed. Apply the migration 20270105090000_lead_campaigns.sql, then reload." : r.error}</Notice>}
      {r.data && (
        <>
          <div className="mt-4">
            <KpiGrid cols={3}>
              <Kpi label="Outreach sent today" value={`${num(r.data.room.today)} of ${num(r.data.room.daily_max)}`} />
              <Kpi label="Can still go today" value={num(r.data.room.room)} note={`${num(r.data.room.reserve)} kept for other mail`} />
              <Kpi label="All email today" value={`${num(r.data.room.quota.day_used)} of ${num(r.data.room.quota.day_limit)}`} />
            </KpiGrid>
          </div>
          {write && cfg.ok && <div className="mt-4"><SendNowForm /></div>}
          <Section title="Campaigns">
            <Table caption="Campaigns" numeric={[2, 3, 4]} head={["Name", "Status", "First emails", "Replies", "Unsubscribed"]} empty="No campaigns yet."
              rows={r.data.rows.map((c) => [
                <Link key="n" href={`/admin/leads/campaigns/${c.id}`} className="font-medium text-primary hover:underline">{c.name}<span className="block text-xs font-normal text-ink-muted">{c.country ?? "All countries"} · {date(c.started_at ?? c.created_at, tz)}</span></Link>,
                <Badge key="s" tone={STATUS[c.status]?.[1] ?? "neutral"}>{STATUS[c.status]?.[0] ?? c.status}</Badge>,
                c.status === "draft" ? `${num(c.audience ?? 0)} ready` : `${num(c.counts.first_sent)} sent${c.counts.first_queued ? `, ${num(c.counts.first_queued)} waiting` : ""}`,
                num(c.counts.replied), num(c.counts.unsubscribed),
              ])} />
          </Section>
          {write && <Section title="New campaign"><NewCampaignForm /></Section>}
        </>
      )}
    </>
  );
}
