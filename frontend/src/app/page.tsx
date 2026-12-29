import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight, BookOpenCheck, Calculator, Database, Globe2, Link2, Lock,
  MonitorPlay, Search, ShieldCheck, Sparkles, type LucideIcon,
} from "lucide-react";
import { JsonLd, PageShell } from "@/components/marketing/ui";
import { ResearchStack } from "@/components/marketing/research-stack";
import { ButtonLink } from "@/components/ds/button";
import { CTASection } from "@/components/ds/card";
import { IconWrapper, type Tone } from "@/components/ds/icons";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { PlanBadge } from "@/components/ds/pricing";
import { CapabilityTabs } from "@/components/marketing/home/capability-tabs";
import { PhoneClip, WalkthroughVideo } from "@/components/marketing/home/clip";
import { Lifecycle } from "@/components/marketing/home/lifecycle";
import { TOOL_ICONS } from "@/components/tools/tool-icons";
import { CLIPS, WALKTHROUGH } from "@/lib/clips";
import { formatMoney } from "@/lib/billing/catalog";
import { RECOMMENDED_PLAN, offeredOnPricing, planCards, type PlanCard } from "@/lib/billing/plan-display";
import { loadPricing } from "@/lib/billing/pricing-load";
import { FEATURED } from "@/lib/tools/directory-core";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOCIAL_LINKS } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: "ToProt | Research Protocol & Study Design Platform" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

// Example questions under the hero. Each opens a plain PubMed keyword search in the Literature Explorer: public, free and without AI,
// so a visitor can try it without an account and without spending AI credits.
const TRY_SEARCHES = [
  { q: "How common is myopia in school children?", keywords: "myopia prevalence school children" },
  { q: "What improves blood pressure control in primary care?", keywords: "blood pressure control primary care intervention" },
  { q: "Does preventive treatment reduce malaria in pregnancy?", keywords: "intermittent preventive treatment malaria pregnancy" },
  { q: "What predicts loss to follow-up in HIV care?", keywords: "loss to follow-up HIV care predictors" },
];

// Plans and prices are read from the database (as on the pricing page), so the page is rebuilt every 5 minutes.
export const revalidate = 300;

// What sets ToProt apart. Each line states something the product does today.
const DIFFERENT: { title: string; line: string; icon: LucideIcon; tone: Tone }[] = [
  { title: "One connected workflow", line: "Enter your study once. Each stage builds on the last, from the first idea to the article.", icon: Link2, tone: "cobalt" },
  { title: "Data and documents together", line: "Datasets, forms, references, PDFs and drafts live in the same project, with files from your device, Google Drive or OneDrive.", icon: Database, tone: "teal" },
  { title: "AI made for research", line: "Drafts use only the papers you filed, AI text is labelled, and values taken from a PDF come with a quote checked word for word.", icon: Sparkles, tone: "violet" },
  { title: "Research from Africa, not left out", line: "Filter searches by authors' country and repeat them on African Index Medicus, Global Index Medicus and AJOL.", icon: Globe2, tone: "terracotta" },
];

const TRUST: { title: string; line: string; icon: LucideIcon }[] = [
  { title: "Methods you can check", line: "Every calculator shows its formula, steps, assumptions and references. Every Data Studio analysis states its assumptions.", icon: BookOpenCheck },
  { title: "Statistics tested against reference software", line: "Results are checked in automated tests against values from established statistical packages.", icon: ShieldCheck },
  { title: "Your projects stay private", line: "Only you and the people you add can see a project. We do not sell your data or use your projects for advertising.", icon: Lock },
  { title: "Real screens, nothing staged", line: "Every clip on this page is the running app, recorded with a fictional demo study.", icon: MonitorPlay },
];

/** "US$7.99" without the "US" or a trailing ".00". */
const usd = (n: number) => formatMoney(n, "USD").replace(/^US/, "").replace(/\.00$/, "");

function PlanColumn({ c }: { c: PlanCard }) {
  const free = c.monthlyUsd === 0;
  const recommended = c.key === RECOMMENDED_PLAN;
  return (
    <li className={`flex flex-col rounded-card border bg-surface p-6 sm:w-[calc(50%-0.5rem)] lg:w-[calc(25%-0.75rem)] ${recommended ? "border-primary shadow-raised" : "border-line shadow-card"}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-ink">{c.name}</h3>
        {recommended && <PlanBadge>Recommended</PlanBadge>}
      </div>
      <p className="mt-3 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tracking-tight text-ink tabular-nums">{c.monthlyUsd === null ? "-" : usd(c.monthlyUsd)}</span>
        <span className="type-support">{free ? "forever" : "a month"}</span>
      </p>
      <p className="type-support mt-2">{c.tagline}</p>
      <ul className="mt-5 flex-1 space-y-2 border-t border-line pt-4">
        {c.figures.slice(0, 3).map((f) => (
          <li key={f.label} className="text-sm text-ink-soft"><span className="font-semibold text-ink tabular-nums">{f.value}</span> {f.label}</li>
        ))}
      </ul>
    </li>
  );
}

// Signed-in visitors are sent to their workspace by the request proxy (lib/supabase/middleware.ts), so this page is the same for
// everyone and is served from cache.
export default async function Home() {
  const pricing = await loadPricing();
  const plans = pricing ? planCards(pricing.catalog, pricing.team, { limits: pricing.limits, more: pricing.more, visible: offeredOnPricing }) : [];

  return (
    <PageShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: "ToProt",
          url: SITE_URL,
          applicationCategory: "EducationalApplication",
          operatingSystem: "Web",
          description: SITE_DESCRIPTION,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      {/* Site name and organisation for search results: helps Google show "ToProt" as the site name and tie the brand to this site. */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: SITE_NAME,
          alternateName: "toprot.org",
          url: `${SITE_URL}/`,
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Organization",
          name: SITE_NAME,
          url: `${SITE_URL}/`,
          logo: `${SITE_URL}/apple-icon.png`,
          sameAs: SOCIAL_LINKS.map((s) => s.href),
          description: SITE_DESCRIPTION,
        }}
      />

      <section className="bg-soft">
        <Container className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2 lg:gap-12">
          <div>
            <p className="type-eyebrow mb-4">Free to start</p>
            <h1 className="type-hero">Your entire research journey. One connected workspace.</h1>
            <p className="type-lead mt-5 max-w-xl">
              Plan your study, write the protocol, collect and analyse your data, then write your dissertation and your paper. What you enter once carries into every stage.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/register" size="lg">Start researching free</ButtonLink>
              <ButtonLink href="/tools" variant="secondary" size="lg">Explore research tools</ButtonLink>
            </div>
            <div className="mt-8">
              <p className="text-sm font-medium text-ink-muted">Try a literature search, no account needed:</p>
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {TRY_SEARCHES.map((t) => (
                  <li key={t.q}>
                    <Link href={`/literature?${new URLSearchParams({ source: "pubmed", keywords: t.keywords })}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink transition-colors hover:border-primary hover:text-primary">
                      <Search className="h-3.5 w-3.5 flex-none text-ink-muted" aria-hidden="true" />{t.q}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <ResearchStack className="w-full max-w-[560px] lg:justify-self-end" />
        </Container>
      </section>

      <Section id="demo" tone="white" labelledBy="demo-h">
        <Container>
          <SectionHeader id="demo-h" align="center" eyebrow="See it at work" title="Follow one study from idea to article" lead="Create the project, write the protocol, build the questionnaire, import the data, run the analysis, then start the dissertation and the paper." />
          <div className="mx-auto mt-10 max-w-4xl">
            <WalkthroughVideo clip={WALKTHROUGH} duration={WALKTHROUGH.duration} />
            <p className="type-caption mt-3 text-center">Recorded in the running app with a fictional demo study.</p>
          </div>
        </Container>
      </Section>

      <Section labelledBy="stages-h">
        <Container>
          <SectionHeader id="stages-h" title="Five stages, each building on the last" lead="Pick a stage to see what you do there and what it carries into the next. No stage is locked." />
          <div className="mt-10"><Lifecycle /></div>
          <p className="type-support mt-6 max-w-3xl">Your study design sets the path: a systematic review writes a review protocol and report, a case report goes straight to the manuscript, and a secondary analysis skips data collection.</p>
        </Container>
      </Section>

      <Section tone="white" labelledBy="features-h">
        <Container>
          <SectionHeader id="features-h" title="Everything a study needs, in one place" action={<a href="#demo" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">Watch the full walkthrough<ArrowRight className="h-4 w-4" aria-hidden="true" /></a>} />
          <div className="mt-10"><CapabilityTabs /></div>
        </Container>
      </Section>

      <Section labelledBy="tools-h">
        <Container>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)] lg:gap-16">
            <PhoneClip clip={CLIPS.calculator} className="lg:order-2" />
            <div className="min-w-0">
              <p className="type-eyebrow mb-3">Free, no account needed</p>
              <h2 id="tools-h" className="type-section">Research calculators you can cite</h2>
              <p className="type-body mt-3 max-w-xl !text-base">Every calculator shows its formula, steps, assumptions and references, so you can defend the number in your proposal.</p>
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {FEATURED.map((f) => {
                  const Icon = TOOL_ICONS[f.icon];
                  return (
                    <li key={f.slug}>
                      <Link href={f.href} className="flex items-center gap-3 rounded-control border border-line bg-surface px-3.5 py-3 text-sm font-medium text-ink transition-colors hover:border-primary hover:text-primary">
                        <Icon className="h-4 w-4 flex-none text-ink-muted" aria-hidden="true" />{f.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-6 rounded-card border border-line bg-surface p-5">
                <p className="flex items-center gap-2 font-semibold text-ink"><Calculator className="h-4 w-4 text-primary" aria-hidden="true" />Planning the whole study?</p>
                <p className="type-support mt-1.5">In a free project, the Protocol Builder works out the sample size for each objective and keeps it with your protocol, ready for the document.</p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <ButtonLink href="/register">Start a free project</ButtonLink>
                  <ButtonLink href="/tools" variant="secondary">All research tools</ButtonLink>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </Section>

      <Section tone="white" labelledBy="different-h">
        <Container>
          <SectionHeader id="different-h" title="Why ToProt is different" />
          <ul className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {DIFFERENT.map((d) => (
              <li key={d.title}>
                <IconWrapper icon={d.icon} tone={d.tone} size="sm" />
                <h3 className="mt-4 font-semibold text-ink">{d.title}</h3>
                <p className="type-support mt-1.5">{d.line}</p>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section labelledBy="plans-h">
        <Container>
          <SectionHeader id="plans-h" align="center" title="Free to start. Upgrade when your study grows." lead="Free covers the calculators and the whole workspace. Paid plans add more projects, regression and meta-analysis in Data Studio, the full AI research assistant and AI credits every month." />
          {plans.length > 0 ? (
            <ul className="mx-auto mt-10 flex max-w-md flex-col gap-4 sm:max-w-none sm:flex-row sm:flex-wrap sm:justify-center">
              {plans.map((c) => <PlanColumn key={c.key} c={c} />)}
            </ul>
          ) : null}
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/register" size="lg">Start free</ButtonLink>
            <ButtonLink href="/pricing" variant="secondary" size="lg">Compare every plan</ButtonLink>
          </div>
          <p className="type-caption mt-4 text-center">Prices in US dollars. Calculators are always free, and Data Studio statistics never use AI credits.</p>
        </Container>
      </Section>

      <Section tone="soft" labelledBy="trust-h">
        <Container>
          <SectionHeader id="trust-h" title="Built to be trusted with your research" />
          <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {TRUST.map((t) => (
              <li key={t.title} className="flex items-start gap-4">
                <t.icon className="mt-0.5 h-5 w-5 flex-none text-primary" aria-hidden="true" />
                <div><h3 className="font-semibold text-ink">{t.title}</h3><p className="type-support mt-1">{t.line}</p></div>
              </li>
            ))}
          </ul>
          <p className="type-support mt-10 border-t border-line pt-6">
            Read our <Link href="/privacy" className="font-medium text-primary hover:underline">privacy policy</Link> and <Link href="/terms#ai" className="font-medium text-primary hover:underline">how AI works in ToProt</Link>.
          </p>
        </Container>
      </Section>

      <CTASection title="Start your research today." description="Create a free account and set up your first project in minutes. No payment details needed." primary={{ label: "Start researching free", href: "/register" }} secondary={{ label: "Explore research tools", href: "/tools" }} />
    </PageShell>
  );
}
