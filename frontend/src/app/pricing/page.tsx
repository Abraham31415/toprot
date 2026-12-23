import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/marketing/ui";
import { Card, CTASection, StatusIndicator } from "@/components/ds/card";
import { ICONS, IconWrapper } from "@/components/ds/icons";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { Accordion, FeatureComparison } from "@/components/ds/pricing";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney, loadCatalog, type Catalog } from "@/lib/billing/catalog";
import {
  RECOMMENDED_PLAN, annualSaving, comparisonTable, offeredOnPricing, planCards, teamTerms, type LimitsByPlan, type MoreLimits, type PlanCard, type TeamTerms,
} from "@/lib/billing/plan-display";
import { loadPlanLimits } from "@/lib/billing/plan-limits-load";
import { acceptingRealPayments, providerInfo } from "@/lib/billing/provider";
import { PlanPicker, type PlanOffer } from "./plan-picker";

export const metadata: Metadata = {
  title: "Pricing: Free Plan, Pro, Advanced and Teams",
  description:
    "ToProt is free to start. Pro and Advanced add AI credits, projects and Data Studio statistics. Teams adds shared projects and datasets for research groups.",
  alternates: { canonical: "/pricing" },
};

// Prices, plans, packs and every plan limit are read from the database, so a change there (or on the admin Plan limits page) shows up
// here within minutes.
export const revalidate = 300;

async function load(): Promise<{ catalog: Catalog; team: TeamTerms; limits: LimitsByPlan; more: MoreLimits } | null> {
  try {
    const db = createAdminClient();
    const [catalog, settings, { limits, more }] = await Promise.all([
      loadCatalog(db, { includeInactive: true }),
      db.from("billing_settings").select("key, value_num").in("key", ["team_base_paid_seats", "team_seat_monthly_credits"]),
      loadPlanLimits(db),
    ]);
    // A paid plan on offer with no price would show "Price not set": treat that as a failed load, not as something to publish.
    const unpriced = catalog.plans.filter((p) => p.isPaid && offeredOnPricing(p) && !p.prices.some((x) => x.currency === "USD")).map((p) => p.key);
    if (unpriced.length) throw new Error(`no active USD price in billing_prices for: ${unpriced.join(", ")}`);
    // Without a limits table the page still shows plans and prices; it only leaves out the rows and figures that need it.
    return { catalog, team: teamTerms(settings.data as { key: string; value_num: number }[] | null), limits, more };
  } catch (e) {
    console.error("Pricing page: could not load plans and prices", e);
    // At build time there is no earlier page to keep, so the page says pricing is temporarily unavailable. After that, throwing makes Next.js
    // keep serving the last good page and try again on the next request, instead of caching a page without prices for 5 minutes.
    if (process.env.NEXT_PHASE === "phase-production-build") return null;
    throw e;
  }
}

function cta(c: PlanCard, onSale: boolean): PlanOffer["cta"] {
  if (c.key === "free") return { href: "/register", label: "Start for free", primary: false };
  // While payments are switched off (local development, or before launch) a paid plan cannot be bought, so its button says so plainly.
  if (!onSale) return { href: "/register", label: "Start free, upgrade later", primary: false };
  if (c.audience === "team") return { href: "/teams", label: "Set up a team", primary: true };
  return { href: "/billing", label: `Choose ${c.name.replace(/^Toprot /, "")}`, primary: c.key === RECOMMENDED_PLAN };
}

/** One label for the Annual switch: the shared saving when every plan saves the same, otherwise the largest. */
function savingLabel(cards: PlanCard[]): string | null {
  const paid = cards.filter((c) => c.key !== "free");
  const all = paid.map((c) => annualSaving(c.monthlyUsd, c.annualUsd)).filter((s): s is string => !!s);
  if (all.length === 0) return null;
  if (all.length === paid.length && new Set(all).size === 1) return all[0];
  const best = Math.max(...paid.map((c) => (c.monthlyUsd && c.annualUsd ? 1 - c.annualUsd / (c.monthlyUsd * 12) : 0)));
  return `Save up to ${Math.floor(best * 100)}%`;
}

const FAQ = [
  { q: "Are the calculators really free?", a: "Yes. Every research calculator is free and needs no account. Calculators run in your browser using fixed formulas and do not use AI." },
  { q: "What are AI credits?", a: "One credit is a fixed amount of AI processing cost (US$0.001). A request is charged for what it actually used, including every model step and any paid tools, and nothing is charged when a request fails. Larger tasks use a stronger model and cost more." },
  { q: "Do Data Studio analyses use AI credits?", a: "No. Statistical analyses and charts are computed by validated statistical code and never use AI credits; they have their own daily allowance per plan. Only asking the AI analyst to interpret or write up results uses credits." },
  { q: "Do unused credits roll over?", a: "No. Plan credits belong to the billing period they were given for and expire when it ends; this includes a team's shared credits. Purchased pack credits are tracked separately and expire after the number of days shown on the pack." },
  { q: "Can I buy extra credits?", a: "Credit packs are for active paid subscribers. Plan credits are used first, then purchased credits. Free accounts keep their introductory credits and can upgrade." },
  { q: "How do Teams credits work?", a: "Each paid Teams period adds the plan's shared credits to the team's pool, plus extra credits for every paid seat beyond the included seats. The pool pays for AI requests on the team's projects, and owners and administrators can set team and per-member limits. Your own projects use your own credits." },
  { q: "What counts toward storage?", a: "Each plan has one storage total for Data Studio datasets, files in your projects' documents and the responses you collect on forms. Your PDF library has its own allowance. When storage is full, nothing is deleted; new uploads and responses wait until you free space or upgrade." },
  { q: "Can I change plans?", a: "You can upgrade at any time; the new plan starts at once and the time you already paid for is kept. A downgrade can be bought once the current paid period ends, so you never lose time you have paid for." },
  { q: "What happens when I cancel?", a: "You keep your plan until the end of the period you paid for. After that your account returns to Free: your studies, references, datasets and documents stay, and AI features run on whatever credits you have left." },
  { q: "What happens when credits run out?", a: "AI features pause. Your studies, calculators, references, literature search, Data Studio analyses, citation formatting and document generation keep working. You can see your balance and usage on the Billing page after signing in." },
];

const ANNUAL_FAQ = { q: "How does annual billing work?", a: "You pay for a year up front, which costs less than twelve monthly payments. Your plan's AI credits still arrive every month and reset each month, exactly as on monthly billing." };

export default async function PricingPage() {
  const loaded = await load();
  // Offer a purchase only when real payments are on. With test keys the checkout works only for test cards, so the page says payments are not open yet.
  const onSale = acceptingRealPayments();
  const provider = providerInfo();
  // Plans that cannot be bought yet are not shown on the public page.
  const cards = loaded ? planCards(loaded.catalog, loaded.team, { limits: loaded.limits, more: loaded.more, visible: offeredOnPricing }) : [];
  const table = loaded ? comparisonTable(loaded.catalog, loaded.team, { hideUnavailable: true, limits: loaded.limits, more: loaded.more }) : null;
  const catalog = loaded?.catalog;
  const seatPrice = catalog?.seatPrices.find((x) => x.currency === "USD") ?? null;

  const offers: PlanOffer[] = cards.map((c) => ({
    key: c.key, name: c.name, tagline: c.tagline, audience: c.audience, monthlyUsd: c.monthlyUsd, annualUsd: c.annualUsd,
    figures: c.figures, buildsOn: c.buildsOn, adds: c.adds, cta: cta(c, onSale), highlighted: c.key === RECOMMENDED_PLAN,
    seats: c.audience === "team" && loaded ? { base: loaded.team.baseSeats, extra: seatPrice ? `Extra seats ${formatMoney(seatPrice.amount, seatPrice.currency)} a month each` : null } : undefined,
  }));
  const footnote = !onSale
    ? "Prices in US dollars."
    : provider.autoRenews
      ? "Prices in US dollars. Paid plans renew automatically until you cancel, and you keep your plan until the end of the period you paid for."
      : "Prices in US dollars. Each period is a separate payment; nothing renews automatically.";

  return (
    <PageShell>
      <section aria-labelledby="page-title" className="bg-gradient-to-b from-surface-soft/70 via-canvas to-canvas">
        <Container className="pb-16 pt-14 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <p className="type-eyebrow">Pricing</p>
            <h1 id="page-title" className="type-hero mt-3">Plans that grow with your research</h1>
            <p className="type-lead mx-auto mt-4 max-w-2xl">Start free with every research calculator. Upgrade for more AI credits, more projects and the complete set of Data Studio statistics.</p>
          </div>

          <div className="mt-12">
            {!catalog || cards.length === 0 ? (
              <Card className="mx-auto max-w-xl text-center"><p className="type-body">Pricing is temporarily unavailable. Please check back shortly.</p></Card>
            ) : (
              <>
                {!onSale && (
                  <p role="status" className="mx-auto mb-10 flex max-w-2xl flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-card border border-warning-line bg-warning-bg px-5 py-3 text-center text-sm text-warning-ink">
                    <StatusIndicator status="warning" compact>Payments not open yet</StatusIndicator>
                    <span>Paid plans cannot be bought yet. Start free today and upgrade once payments open.</span>
                  </p>
                )}
                <PlanPicker plans={offers} saving={savingLabel(cards)} footnote={footnote} />
              </>
            )}
          </div>
        </Container>
      </section>

      {catalog && cards.length > 0 && (
        <>
          <Section spacing="sm" tone="white">
            <Container>
              <ul className="grid gap-6 sm:grid-cols-3">
                {[
                  { icon: ICONS.sampleSize, title: "Calculators are always free", text: "Every research calculator works without an account." },
                  { icon: ICONS.statistics, title: "Statistics never use credits", text: "Data Studio analyses have their own daily allowance." },
                  { icon: ICONS.ethics, title: "Secure payments", text: `Processed by ${provider.name}. ToProt never sees your payment details.` },
                ].map((t) => (
                  <li key={t.title} className="flex items-start gap-3">
                    <IconWrapper icon={t.icon} tone="cobalt" size="sm" />
                    <div><p className="text-sm font-semibold text-ink">{t.title}</p><p className="type-support mt-0.5">{t.text}</p></div>
                  </li>
                ))}
              </ul>
            </Container>
          </Section>

          {table && (
            <Section id="compare" labelledBy="compare-h">
              <Container>
                <SectionHeader id="compare-h" align="center" eyebrow="Compare" title="Every plan, side by side" lead="Limits, AI features and statistical methods for each plan. A project follows the plan of its owner, or of its team." />
                <FeatureComparison caption="Plans compared" columns={table.columns} columnNotes={table.columnNotes} highlightColumn={cards.findIndex((c) => c.key === RECOMMENDED_PLAN)} rows={table.rows} />
              </Container>
            </Section>
          )}

          {catalog.packs.length > 0 && (
            <Section tone="white" labelledBy="packs-h">
              <Container>
                <SectionHeader id="packs-h" eyebrow="Add-ons" title="Need more AI credits?" lead="Top up with a prepaid pack when your plan's monthly credits run low. Packs are for active paid subscribers. Plan credits are used first, and purchased credits are tracked separately." />
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {catalog.packs.map((k) => {
                    const p = k.prices.find((x) => x.currency === "USD") ?? k.prices[0];
                    const name = k.name.includes(":") ? k.name.split(":")[0].trim() : null;
                    return (
                      <li key={k.key}>
                        <Card padding="lg" className="h-full">
                          {name && <p className="type-label !text-ink-muted">{name}</p>}
                          <p className="mt-1 text-2xl font-semibold tracking-tight text-ink tabular-nums">{k.credits.toLocaleString("en-US")}<span className="ml-1.5 text-sm font-normal text-ink-muted">credits</span></p>
                          <p className="mt-4 text-base font-medium text-ink tabular-nums">{p ? formatMoney(p.amount, p.currency) : "-"}</p>
                          <p className="type-caption mt-0.5">Valid for {k.expiryDays} days after purchase</p>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </Container>
            </Section>
          )}

          <Section tone="soft" labelledBy="faq-h">
            <Container>
              <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
                <div>
                  <p className="type-eyebrow mb-2">Questions</p>
                  <h2 id="faq-h" className="type-section">Plans, credits and billing</h2>
                  <p className="type-body mt-3">Short answers to what people ask before they upgrade. For more, read the <Link href="/docs" className="font-medium text-primary hover:underline">documentation</Link>.</p>
                </div>
                <div>
                  <Accordion items={cards.some((c) => c.annualUsd !== null) ? [...FAQ.slice(0, 3), ANNUAL_FAQ, ...FAQ.slice(3)] : FAQ} />
                  <p className="type-caption mt-5">{provider.processorNote} A plan or credits are added only after the payment has been confirmed.</p>
                </div>
              </div>
            </Container>
          </Section>

          <CTASection title="Start your next study on ToProt" description="Free to start, with no payment details needed. Upgrade when your research needs more." primary={{ label: "Create a free account", href: "/register" }} secondary={{ label: "Explore research tools", href: "/tools" }} />
        </>
      )}
    </PageShell>
  );
}
