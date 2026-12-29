import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Source_Serif_4 } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, BookOpenCheck, Calculator, Check, Lock,
  MonitorPlay, Search, ShieldCheck, type LucideIcon,
} from "lucide-react";
import { JsonLd, PageShell } from "@/components/marketing/ui";
import { ResearchStack } from "@/components/marketing/research-stack";
import { ButtonLink } from "@/components/ds/button";
import { CTASection } from "@/components/ds/card";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { Accordion } from "@/components/ds/pricing";
import { CapabilityTabs } from "@/components/marketing/home/capability-tabs";
import { ScreenClip, WalkthroughVideo } from "@/components/marketing/home/clip";
import { Lifecycle } from "@/components/marketing/home/lifecycle";
import { FilesMini, QuoteMini, SampleSizeMini, SearchMini, WorkflowMini } from "@/components/marketing/home/mini";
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

// Example questions under the hero. Each opens a plain PubMed keyword search in the Literature Explorer: public, free and without AI,
// so a visitor can try it without an account and without spending AI credits.
const TRY_SEARCHES = [
  { q: "How common is myopia in school children?", keywords: "myopia prevalence school children" },
  { q: "What improves blood pressure control in primary care?", keywords: "blood pressure control primary care intervention" },
  { q: "Does preventive treatment reduce malaria in pregnancy?", keywords: "intermittent preventive treatment malaria pregnancy" },
  { q: "What predicts loss to follow-up in HIV care?", keywords: "loss to follow-up HIV care predictors" },
];

// Display serif for the homepage's headings only; the rest of the site keeps Geist.
const display = Source_Serif_4({ subsets: ["latin"], weight: ["500", "600"], style: ["normal", "italic"], variable: "--font-display", display: "swap" });

/** The one emphasised word in a heading, set in italic ToProt teal. */
function A({ children }: { children: ReactNode }) {
  return <em className="accent">{children}</em>;
}

// Plans and prices are read from the database (as on the pricing page), so the page is rebuilt every 5 minutes.
export const revalidate = 300;

// What sets ToProt apart. Each line states something the product does today.
const DIFFERENT: { title: string; line: string; mini: () => ReactNode }[] = [
  { title: "One connected workflow", line: "Enter your study once. Each stage builds on the last, from the first idea to the article.", mini: WorkflowMini },
  { title: "Data and documents together", line: "Keep your datasets, questionnaires, references, PDFs and research documents together. Access your work across every stage of your project.", mini: FilesMini },
  { title: "AI you can verify", line: "Generate research drafts grounded in your own literature. AI-generated content is clearly labelled, and extracted information comes with source quotations for verification.", mini: QuoteMini },
  { title: "Search beyond the usual databases", line: "Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref at once, filter by where the authors work, and repeat the search on regional indexes most tools miss, such as Global Index Medicus and AJOL.", mini: SearchMini },
];

/** Databases ToProt searches itself: the Literature Explorer's sources and the review's trial registry search. */
const SEARCHED = ["PubMed", "Europe PMC", "OpenAlex", "Semantic Scholar", "Crossref", "ClinicalTrials.gov"];

/** What ToProt checks about a reference, each something it does today, shown on a clearly made-up sample reference. */
const REFERENCE_CHECKS = [
  "Details taken from its DOI or PubMed record",
  "Retraction status checked with the source",
  "Not a duplicate of a reference you already have",
  "Free full text found where one exists",
];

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
  { title: "Real screens, nothing staged", line: "Every clip on this page is a recording of the running app, not a mock-up.", icon: MonitorPlay },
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

      <div className={`home-polish ${display.variable}`}>
      <section className="bg-soft">
        <Container className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2 lg:gap-12">
          <div>
            <p className="type-eyebrow mb-4">Free to start</p>
            <h1 className="type-hero">Your entire research journey. One <A>connected</A> workspace.</h1>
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

      <div className="border-b border-line bg-surface">
        <Container className="flex flex-col gap-2 py-5 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
          <span className="font-medium text-ink-muted">Searches</span>
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 font-semibold text-ink">
            {SEARCHED.map((d) => <li key={d}>{d}</li>)}
          </ul>
          <span className="text-ink-muted">and links to Global Index Medicus, African Index Medicus and AJOL</span>
        </Container>
      </div>

      <Section id="demo" tone="white" labelledBy="demo-h">
        <Container>
          <SectionHeader id="demo-h" align="center" eyebrow="See it at work" title={<>Follow one study from idea to <A>article</A></>} lead="Create the project, write the protocol, build the questionnaire, import the data, run the analysis, then start the dissertation and the paper." />
          <div className="mx-auto mt-10 max-w-4xl">
            <WalkthroughVideo clip={WALKTHROUGH} duration={WALKTHROUGH.duration} />
            <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal/10 px-2.5 py-0.5 text-xs font-semibold text-teal-ink"><span className="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden="true" />Real run, recorded · shown 1.6× faster</span>
              <span className="type-support">See how one research project moves through all five stages in ToProt.</span>
            </p>
            <div className="mt-6 flex justify-center"><ButtonLink href="/register" size="lg">Start your research project</ButtonLink></div>
          </div>
        </Container>
      </Section>

      <Section labelledBy="stages-h">
        <Container>
          <SectionHeader id="stages-h" title={<>Five stages, each <A>building</A> on the last</>} lead="Pick a stage to see what you do there and what it carries into the next. No stage is locked." />
          <div className="mt-10"><Lifecycle /></div>
          <p className="type-support mt-6 max-w-3xl">Your study design sets the path: a systematic review writes a review protocol and report, a case report goes straight to the manuscript, and a secondary analysis skips data collection.</p>
        </Container>
      </Section>

      <Section tone="white" labelledBy="features-h">
        <Container>
          <SectionHeader id="features-h" title={<>Everything a study needs, in <A>one place</A></>} action={<a href="#demo" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">Watch the full walkthrough<ArrowRight className="h-4 w-4" aria-hidden="true" /></a>} />
          <div className="mt-10"><CapabilityTabs /></div>
        </Container>
      </Section>

      <Section labelledBy="tools-h">
        <Container>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14">
            <ScreenClip clip={CLIPS.calculator} className="lg:order-2" />
            <div className="min-w-0">
              <p className="type-eyebrow mb-3">Free, no account needed</p>
              <h2 id="tools-h" className="type-section">Research calculators you can <A>cite</A></h2>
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
                <div className="mt-4"><SampleSizeMini /></div>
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
          <SectionHeader id="different-h" title={<>Why ToProt is <A>different</A></>} />
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {DIFFERENT.map((d) => (
              <li key={d.title} className="flex min-w-0 flex-col rounded-frame border border-line bg-surface p-4 shadow-card">
                <d.mini />
                <h3 className="mt-5 font-semibold text-ink">{d.title}</h3>
                <p className="type-support mt-1.5">{d.line}</p>
              </li>
            ))}
          </ul>
          <p className="type-caption mt-4">The small screens above use made-up data.</p>
          <div className="mt-12 grid items-start gap-6 lg:grid-cols-2">
            <figure className="min-w-0 overflow-hidden rounded-frame border border-line bg-surface shadow-card">
              <Image src="/screenshots/home-stages.webp" width={1110} height={190} sizes="(min-width: 1024px) 560px, 100vw" loading="lazy" className="block h-auto w-full"
                alt="A project page showing its five stages in a row: Research project, Full protocol builder (current), Research execution, Dissertation builder and Manuscript builder, with the protocol tabs below." />
              <figcaption className="type-caption border-t border-line bg-canvas px-4 py-2">Every project shows the stages it goes through and where it stands.</figcaption>
            </figure>
            <figure className="min-w-0 overflow-hidden rounded-frame border border-line bg-surface shadow-card">
              <Image src="/screenshots/home-literature.webp" width={1110} height={360} sizes="(min-width: 1024px) 560px, 100vw" loading="lazy" className="block h-auto w-full"
                alt="Literature Explorer results filtered to East African authors: links to repeat the search on Global Index Medicus, African Index Medicus and AJOL, and a paper with its journal, DOI, a link to the original and a free version." />
              <figcaption className="type-caption border-t border-line bg-canvas px-4 py-2">A search filtered by authors&apos; country, with each paper&apos;s DOI and a link to the original.</figcaption>
            </figure>
          </div>
          <figure className="mx-auto mt-6 max-w-2xl rounded-frame border border-line bg-surface p-5 shadow-card sm:p-6">
            <p className="type-eyebrow !text-[0.7rem]">Sample reference</p>
            <p className="mt-2 text-sm leading-6 text-ink">Example A, Sample B. Myopia among school children: a sample reference. <i>Sample Journal of Demonstrations</i>. 2024;12(3):45-67.</p>
            <ul className="mt-4 grid gap-2 border-t border-line pt-4 sm:grid-cols-2">
              {REFERENCE_CHECKS.map((c) => (
                <li key={c} className="flex items-start gap-2 text-sm text-ink-soft"><Check className="mt-0.5 h-4 w-4 flex-none text-teal-ink" aria-hidden="true" />{c}</li>
              ))}
            </ul>
            <figcaption className="type-caption mt-4">What ToProt checks as you find and add references, shown on a made-up example.</figcaption>
          </figure>
        </Container>
      </Section>

      <Section labelledBy="plans-h">
        <Container>
          <SectionHeader id="plans-h" align="center" title={<>Free to start. Upgrade when your study <A>grows</A>.</>} lead="Free covers the calculators and the whole workspace. Paid plans add more projects, regression and meta-analysis in Data Studio, the full AI research assistant and AI credits every month." />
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
          <p className="type-caption mt-6 text-center">Prices in US dollars. Calculators are always free, and Data Studio statistics never use AI credits. Buying for a department or university? <Link href="/contact" className="font-medium text-primary hover:underline">Contact us</Link>.</p>
        </Container>
      </Section>

      <Section tone="navy" labelledBy="trust-h">
        <Container>
          <SectionHeader id="trust-h" onDark title={<>Built to be <A>trusted</A> with your research</>} />
          <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {TRUST.map((t) => (
              <li key={t.title} className="flex items-start gap-4">
                <t.icon className="mt-0.5 h-5 w-5 flex-none text-teal" aria-hidden="true" />
                <div><h3 className="font-semibold text-white">{t.title}</h3><p className="mt-1 text-sm leading-6 text-white/75">{t.line}</p></div>
              </li>
            ))}
          </ul>
          <p className="mt-10 border-t border-white/15 pt-6 text-sm text-white/75">
            Read our <Link href="/privacy" className="font-medium text-white underline decoration-teal underline-offset-4 hover:text-teal">privacy policy</Link> and <Link href="/terms#ai" className="font-medium text-white underline decoration-teal underline-offset-4 hover:text-teal">how AI works in ToProt</Link>.
          </p>
        </Container>
      </Section>

      <Section tone="white" labelledBy="faq-h">
        <Container>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
            <h2 id="faq-h" className="type-section">Questions researchers <A>ask</A></h2>
            <Accordion items={FAQ} />
          </div>
        </Container>
      </Section>

      </div>

      <CTASection title="Start your research today." description="Create a free account and set up your first project in minutes. No payment details needed." primary={{ label: "Start researching free", href: "/register" }} secondary={{ label: "Explore research tools", href: "/tools" }} />
    </PageShell>
  );
}
