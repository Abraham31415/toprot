import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, Calculator, Lock, MonitorPlay, ShieldCheck, type LucideIcon } from "lucide-react";
import { JsonLd, PageShell } from "@/components/marketing/ui";
import { ButtonLink } from "@/components/ds/button";
import { CTASection } from "@/components/ds/card";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { Accordion } from "@/components/ds/pricing";
import { ScreenClip, WalkthroughVideo } from "@/components/marketing/home/clip";
import { Different } from "@/components/marketing/home/different";
import { FirstScreen } from "@/components/marketing/home/first-screen";
import { Lifecycle } from "@/components/marketing/home/lifecycle";
import { Paths } from "@/components/marketing/home/paths";
import { Tools } from "@/components/marketing/home/tools";
import { TOOL_ICONS } from "@/components/tools/tool-icons";
import { CLIPS, WALKTHROUGH } from "@/lib/clips";
import { RECOMMENDED_PLAN, annualSaving, comparisonTable, offeredOnPricing, planCards, type ComparisonRow, type PlanCard } from "@/lib/billing/plan-display";
import { HomePlans, type HomePlan } from "@/components/marketing/home/plans";
import { loadPricing } from "@/lib/billing/pricing-load";
import { FEATURED } from "@/lib/tools/directory-core";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOCIAL_LINKS } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: "ToProt | Research Protocol & Study Design Platform" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

// Plans and prices are read from the database (as on the pricing page), so the page is rebuilt every 5 minutes.
export const revalidate = 300;

const FAQ = [
  { q: "Do I need an account?", a: "The research calculators work without one. Projects, the protocol builder, questionnaires, Data Studio and the writing tools need a free account, and no payment details." },
  { q: "Is my research private?", a: "Your projects are private to you and the people you add. We do not sell your data or use your projects for advertising, and our administrator tools do not show the content of your projects." },
  { q: "How does ToProt use AI?", a: "AI is optional and uses credits. Drafts use only the papers you filed, AI text is labelled, and values taken from a PDF come with a quote checked against it. Statistics in Data Studio never use AI or credits." },
  { q: "Can I take my work elsewhere?", a: "Yes. Export documents to Word, references to RIS, BibTeX or EndNote, and datasets to CSV, Stata, SPSS or REDCap." },
  { q: "Does it work on a phone?", a: "Yes. Every screen is tested at phone and laptop width, so you can work between clinics, lectures and data collection." },
];

const TRUST: { title: string; line: string; icon: LucideIcon }[] = [
  { title: "Methods you can check", line: "Every calculator shows its formula, steps, assumptions and references. Every Data Studio analysis states its assumptions.", icon: BookOpenCheck },
  { title: "Statistics tested against reference software", line: "Results are checked in automated tests against values from established statistical packages.", icon: ShieldCheck },
  { title: "Your projects stay private", line: "Only you and the people you add can see a project. We do not sell your data or use your projects for advertising.", icon: Lock },
  { title: "Real screens, not mock-ups", line: "Every clip on this page is a recording of the running app.", icon: MonitorPlay },
];

// The plan comparison regrouped by what a researcher does at each stage. Price rows stay on the cards.
const STAGE_GROUPS: { name: string; from: (r: ComparisonRow) => boolean }[] = [
  { name: "Literature", from: (r) => r.group === "PDF library" },
  { name: "Data collection", from: (r) => r.group === "Data collection" },
  { name: "Analysis", from: (r) => r.group === "Data Studio statistics" || (r.group === "Projects and data" && !STORAGE_ROWS.has(r.label)) },
  { name: "AI", from: (r) => r.group === "AI" },
  { name: "Storage", from: (r) => STORAGE_ROWS.has(r.label) },
  { name: "Working together", from: (r) => r.group === "People per project" || r.label === "Seats" || r.label === "Extra seats" },
];
const STORAGE_ROWS = new Set(["Storage", "Storage per project", "Upload size"]);
/** The rows each card shows: the ones that differ most between plans, under shorter names. */
const CARD_FACTS: [label: string, short: string][] = [["AI credits", "AI credits"], ["Projects", "Projects"], ["PDFs", "Library papers"], ["Responses a month", "Responses a month"], ["Storage", "Storage"]];

function stageRows(rows: ComparisonRow[]): ComparisonRow[] {
  return STAGE_GROUPS.flatMap((g) => rows.filter(g.from).map((r) => ({ ...r, group: g.name })));
}

/** The annual saving, when every paid plan saves the same; otherwise none is shown. */
function savingText(cards: PlanCard[]): string | null {
  const all = cards.filter((c) => c.key !== "free").map((c) => annualSaving(c.monthlyUsd, c.annualUsd)).filter((x): x is string => !!x);
  return all.length > 0 && new Set(all).size === 1 ? all[0] : null;
}

// Signed-in visitors are sent to their workspace by the request proxy (lib/supabase/middleware.ts), so this page is the same for
// everyone and is served from cache.
export default async function Home() {
  const pricing = await loadPricing();
  const plans = pricing ? planCards(pricing.catalog, pricing.team, { limits: pricing.limits, more: pricing.more, visible: offeredOnPricing }) : [];
  const table = pricing ? comparisonTable(pricing.catalog, pricing.team, { hideUnavailable: true, limits: pricing.limits, more: pricing.more }) : null;
  const homePlans: HomePlan[] = plans.map((c, i) => ({
    key: c.key, name: c.name, tagline: c.tagline, monthlyUsd: c.monthlyUsd, annualUsd: c.annualUsd, team: c.audience === "team", highlighted: c.key === RECOMMENDED_PLAN,
    facts: CARD_FACTS.flatMap(([label, short]) => {
      const v = table?.rows.find((r) => r.label === label)?.values[i];
      return typeof v === "string" ? [{ label: short, value: v }] : [];
    }),
  }));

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

      <FirstScreen />

      <Section id="demo" tone="white" labelledBy="demo-h">
        <Container>
          <SectionHeader id="demo-h" align="center" eyebrow="See it at work" title="Follow one study from idea to article" lead="Search the literature, write with AI, analyse the data and publish. Then see how a systematic review works." />
          <div className="mx-auto mt-10 max-w-4xl">
            <WalkthroughVideo clip={WALKTHROUGH} duration={WALKTHROUGH.duration} subtitles={WALKTHROUGH.subtitles} />
            <div className="mt-8 flex justify-center"><ButtonLink href="/register" size="lg">Start your research project</ButtonLink></div>
          </div>
        </Container>
      </Section>

      <Section labelledBy="stages-h">
        <Container>
          <SectionHeader id="stages-h" title="Five stages, each building on the last" lead="Pick a stage to watch it. No stage is locked." />
          <div className="sm:mt-10"><Lifecycle /></div>
          <Paths />
        </Container>
      </Section>

      <Section tone="white" labelledBy="features-h">
        <Container>
          <SectionHeader id="features-h" title="Everything a study needs, in one place" action={<Link href="/features" prefetch={false} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">All features<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>} />
          <div className="sm:mt-10"><Tools /></div>
        </Container>
      </Section>

      <Section labelledBy="tools-h">
        <Container>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14">
            <ScreenClip clip={CLIPS.calculator} className="lg:order-2" />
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
          <div className="sm:mt-10"><Different /></div>
        </Container>
      </Section>

      <Section labelledBy="plans-h">
        <Container>
          <SectionHeader id="plans-h" align="center" title="Free to start. Upgrade when your study grows." lead="Free covers the calculators and the whole workspace." />
          {table && homePlans.length > 0 ? (
            <div className="mt-10">
              <HomePlans plans={homePlans} saving={savingText(plans)} columns={table.columns} columnNotes={table.columnNotes} rows={stageRows(table.rows)} />
            </div>
          ) : (
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <ButtonLink href="/register" size="lg">Start free</ButtonLink>
              <ButtonLink href="/pricing" variant="secondary" size="lg">See pricing and plans</ButtonLink>
            </div>
          )}
          <p className="type-caption mt-6 text-center">Prices in US dollars. Buying for a department or university? <Link href="/contact" className="font-medium text-primary hover:underline">Contact us</Link>.</p>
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

      <Section tone="white" labelledBy="faq-h">
        <Container>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
            <h2 id="faq-h" className="type-section">Questions researchers ask</h2>
            <Accordion items={FAQ} />
          </div>
        </Container>
      </Section>

      <CTASection title="Start your research today." description="Create a free account and set up your first project in minutes. No payment details needed." primary={{ label: "Start researching free", href: "/register" }} secondary={{ label: "Explore research tools", href: "/tools" }} />
    </PageShell>
  );
}
