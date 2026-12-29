import { AdSpendForm } from "@/components/admin/ad-spend-form";
import { Kpi, KpiGrid, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { costPer, googleSuffix, spendTotals, type AdCampaignReport } from "@/lib/admin/ad-campaigns";
import { date, money, num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { SITE_URL } from "@/lib/site";

export const metadata = { title: "Ad campaigns" };

const paidText = (paid: Record<string, number>) => {
  const rows = Object.entries(paid ?? {}).filter(([, v]) => Number(v) > 0);
  return rows.length ? rows.map(([c, v]) => money(v, c)).join(" + ") : "-";
};
const usd = (v: number | null) => (v === null ? "-" : money(v));

// What each campaign brought in over its whole life: sign-ups, paying users, verified payments, and the spend typed by hand.
export default async function AdCampaignsPage() {
  const s = await requireAdmin();
  const tz = adminTimeZone();
  const r = await loadReport<AdCampaignReport>(s, "admin_ad_campaigns");
  const readOnly = s.role === "viewer";
  const rows = r.data?.campaigns ?? [];
  const t = spendTotals(rows);
  const sources = [...new Set(["google", ...rows.map((x) => x.source).filter((x) => x !== "(none)")])];
  const campaigns = [...new Set(rows.map((x) => x.campaign).filter((x) => x !== "(none)"))];

  return (
    <>
      <PageTitle title="Ad campaigns" lead="Sign-ups, payments and cost per paying user for each campaign." />
      <Hint label="How to tag a Google ad" className="mt-2">
        <p>In Google Ads, open the campaign, then Settings, Campaign URL options, Final URL suffix, and paste:</p>
        <p><code className="break-all">{googleSuffix("east-africa-test")}</code></p>
        <p>Change the last part to your campaign&apos;s name (lower case, no spaces). Keep the final URL itself plain, for example {SITE_URL}/tools/sample-size-calculator.</p>
        <p>A visitor&apos;s source is remembered for 30 days, so a sign-up days later still counts. Clicks Google tags only with its own click code count as source google with no campaign.</p>
        <p>Type what you spent below; cost per paying user uses it.</p>
      </Hint>
      {r.error && <Notice tone="danger">{r.setup ? "Apply the migration 20270327090000_ad_campaign_results.sql, then reload." : r.error}</Notice>}
      {r.data && (
        <>
          <Section title="Campaigns with spend">
            <KpiGrid>
              <Kpi label="Spend" value={money(t.spend)} note={`${num(t.campaigns)} campaign${t.campaigns === 1 ? "" : "s"}`} />
              <Kpi label="Sign-ups" value={num(t.signups)} note={t.perSignup === null ? undefined : `${money(t.perSignup)} each`} />
              <Kpi label="Paying users" value={num(t.paying)} note={t.paidUsd ? `${money(t.paidUsd)} paid` : undefined} />
              <Kpi label="Cost per paying user" value={usd(t.perPaying)} />
            </KpiGrid>
          </Section>
          <Section title="By campaign">
            <Table caption="Ad campaign results" numeric={[1, 2, 3, 4, 5, 6]}
              head={["Campaign", "Sign-ups", "Paid", "Amount paid", "Spend", "Per sign-up", "Per paying user"]}
              empty="No sign-up has a source yet. Tag your ad links as shown in the hint above."
              rows={rows.map((c) => [
                <span key="c"><span className="font-medium text-ink">{c.campaign === "(none)" ? "No campaign tag" : c.campaign}</span>
                  <span className="block text-xs text-ink-muted">{c.source}{c.medium ? ` · ${c.medium}` : ""}{c.first_signup ? ` · ${date(c.first_signup, tz)} to ${date(c.last_signup, tz)}` : ""}</span></span>,
                num(c.signups), num(c.paying_users), paidText(c.paid), usd(c.spend_usd === null ? null : Number(c.spend_usd)),
                usd(costPer(c.spend_usd, c.signups)), usd(costPer(c.spend_usd, c.paying_users)),
              ])} />
            <p className="type-caption mt-2">
              Paid counts verified payments that were not refunded, at any time after sign-up. {num(r.data.no_source)} account{Number(r.data.no_source) === 1 ? "" : "s"} registered
              {r.data.tracking_since ? ` since ${date(r.data.tracking_since, tz)}` : ""} with no source recorded (direct visits, or browsers that ask not to be tracked).
            </p>
          </Section>
          <Section title="Enter spend" lead="What the campaign cost so far, from Google Ads. Leave the amount blank to clear it.">
            {readOnly ? <Notice tone="warning">Your administrator role is read-only, so you cannot enter spend.</Notice> : null}
            <AdSpendForm sources={sources} campaigns={campaigns} disabled={readOnly} />
          </Section>
        </>
      )}
    </>
  );
}
