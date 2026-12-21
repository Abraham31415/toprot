import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Kpi, KpiGrid, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { CampaignStateForm, StartCampaignForm } from "@/components/admin/campaign-forms";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime, money, num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { campaignLink, outreachSender } from "@/lib/outreach/compose";
import { campaignCost, type CampaignResults } from "@/lib/outreach/results";
import { STATUS, type Counts, type Room } from "@/lib/outreach/types";

export const metadata = { title: "Campaign" };
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKIP: Record<string, string> = { not_contactable: "No longer contactable", replied: "Replied", unsubscribed: "Unsubscribed", bounced: "Bounced", complained: "Marked as spam", cancelled: "Cancelled" };

type Data = {
  campaign: { id: string; name: string; slug: string; country: string | null; include_follow_up: boolean; status: string; created_at: string; started_at: string | null; finished_at: string | null; started_by_email: string | null };
  counts: Counts; room: Room; audience: number | null;
  recipients: { lead_id: string; email: string; step: string; status: string; skip_reason: string | null; due_at: string; sent_at: string | null; delivered_at: string | null; bounced_at: string | null; complained_at: string | null; replied_at: string | null; unsubscribed_at: string | null; error: string | null }[];
};

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [r, res] = await Promise.all([
    loadReport<Data | null>(s, "admin_outreach_campaign", { p_id: id }),
    loadReport<(CampaignResults & { signed_up_leads: string[] }) | null>(s, "admin_outreach_campaign_results", { p_id: id }),
  ]);
  if (r.error) return <><PageTitle title="Campaign" /><Notice tone="danger">{r.error}</Notice></>;
  if (!r.data) notFound();
  const { campaign: c, counts } = r.data;
  const tz = adminTimeZone();
  const write = s.role !== "viewer";
  const cfg = outreachSender();
  const results = res.data;
  const joined = new Set(results?.signed_up_leads ?? []);
  const cost = results ? campaignCost(results) : null;
  const usd = (x: number) => money(x, "USD", x > 0 && x < 1 ? 4 : 2);
  const state = (x: Data["recipients"][number]) =>
    x.status === "skipped" ? SKIP[x.skip_reason ?? ""] ?? "Skipped"
      : x.status === "sent" ? [x.complained_at && "Marked as spam", x.bounced_at && "Bounced", x.unsubscribed_at && "Unsubscribed", x.replied_at && "Replied", x.delivered_at ? "Delivered" : "Sent"].find(Boolean)
      : x.status === "queued" ? `Waiting until ${dateTime(x.due_at, tz)}` : x.status === "failed" ? `Failed${x.error ? `: ${x.error}` : ""}` : "Sending";

  return (
    <>
      <p className="mb-2 text-sm"><Link href="/admin/leads/campaigns" className="text-primary hover:underline">Campaigns</Link></p>
      <PageTitle title={c.name} lead={`${c.country ?? "All countries"} · ${c.include_follow_up ? "with follow-up" : "no follow-up"}${c.started_at ? ` · started ${dateTime(c.started_at, tz)}${c.started_by_email ? ` by ${c.started_by_email}` : ""}` : ""}`}
        actions={<Badge tone={STATUS[c.status]?.[1] ?? "neutral"}>{STATUS[c.status]?.[0] ?? c.status}</Badge>} />

      {c.status === "draft" ? (
        <Section title="Start" lead={`${num(r.data.audience ?? 0)} leads have an approved draft, can be contacted and have never been emailed.`}>
          {!cfg.ok && <Notice tone="setup">Sending is not set up: add {cfg.missing.join(", ")} in Vercel and redeploy.</Notice>}
          {write && cfg.ok && <StartCampaignForm id={c.id} audience={r.data.audience ?? 0} />}
          <p className="type-caption mt-2 break-all">Link in each email: {campaignLink(c.slug)}</p>
        </Section>
      ) : (
        <div className="mt-4">
          <KpiGrid cols={4}>
            <Kpi label="First emails sent" value={num(counts.first_sent)} note={counts.first_queued ? `${num(counts.first_queued)} waiting` : undefined} />
            <Kpi label="Follow-ups sent" value={num(counts.follow_up_sent)} note={counts.follow_up_queued ? `${num(counts.follow_up_queued)} waiting` : undefined} />
            <Kpi label="Replied" value={num(counts.replied)} />
            <Kpi label="Unsubscribed" value={num(counts.unsubscribed)} note={`${num(counts.bounced)} bounced, ${num(counts.complained)} spam`} />
          </KpiGrid>
          {results && cost && (
            <div className="mt-3">
              <KpiGrid cols={4}>
                <Kpi label="Signed up" value={num(results.signed_up)} note={`${num(results.by_address)} same address, ${num(results.by_link)} by link`} />
                <Kpi label="Created a project" value={num(results.with_project)} />
                <Kpi label="Paid" value={num(results.paid)} />
                <Kpi label="Cost per sign-up" value={cost.perSignUp === null ? "-" : usd(cost.perSignUp)} note={`${usd(cost.total)} for drafts and email`} />
              </KpiGrid>
            </div>
          )}
          {res.error && !res.setup && <Notice tone="danger">{res.error}</Notice>}
        </div>
      )}
      {write && <div className="mt-4"><CampaignStateForm id={c.id} status={c.status} /></div>}

      {c.status !== "draft" && (
        <Section title="Recipients">
          <Table caption="Recipients" head={["Lead", "Email", "State"]} empty="Nobody."
            rows={r.data.recipients.map((x) => [
              <Link key="l" href={`/admin/leads/${x.lead_id}`} className="break-all text-primary hover:underline">{x.email}</Link>,
              x.step === "first" ? "First" : "Follow-up",
              <span key="s" className="text-sm">{state(x)}{x.step === "first" && joined.has(x.lead_id) && <> <Badge tone="success">Signed up</Badge></>}</span>,
            ])} />
        </Section>
      )}
    </>
  );
}
