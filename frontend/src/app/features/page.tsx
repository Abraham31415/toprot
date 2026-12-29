import type { Metadata } from "next";
import { BarChart3, BookOpen, BrainCircuit, Calculator, Calendar, ClipboardCheck, ClipboardList, FilePenLine, FileText, Files, FlaskConical, GitMerge, Library, ListChecks, ListFilter, MessageSquareText, ShieldCheck, Sigma, Users } from "lucide-react";
import { PageShell } from "@/components/marketing/ui";
import { ResearchStack } from "@/components/marketing/research-stack";
import { ButtonLink } from "@/components/ds/button";
import { CTASection, FeatureCard, ResearchModuleCard } from "@/components/ds/card";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { FeatureShowcase, ProductScreenshot, WorkflowSteps } from "@/components/ds/showcase";
import { connectionsOn } from "@/lib/features/connections";
import { featureHref, featurePagesFor } from "@/lib/features/pages";
import { FEATURES } from "@/lib/site";
import { SHOTS, type Shot } from "@/lib/screenshots";

const shot = (s: Shot) => <ProductScreenshot {...s} sizes="(min-width: 1024px) 560px, 100vw" />;

export const metadata: Metadata = {
  title: "Features: Protocol Builder, Statistics and References",
  description:
    "Protocol builder, sample size and statistics, Data Studio, literature search, reference manager, writing editor, supervisor review and an AI assistant.",
  alternates: { canonical: "/features" },
};

const feature = (slug: string) => FEATURES.find((f) => f.slug === slug)!;

// The details of a showcased feature. Integrations are named only when they are switched on (lib/features/connections.ts), so the page
// never offers one that is not.
function benefitsOf(slug: string): string[] {
  const { details } = feature(slug);
  const { zoteroSync, drives } = connectionsOn();
  if (slug === "reference-manager" && zoteroSync) {
    const sync = "Connect a project to your Zotero library to pull changes in and send references back. Mendeley and EndNote are supported through their file exports.";
    return [...details.slice(0, 2), sync, ...details.slice(2)];
  }
  if (slug === "academic-editor" && drives.length > 0) return details.map((d, i) => (i === 1 ? `${d} You can also save documents to ${drives.join(" or ")}.` : d));
  return details;
}

// Every feature in FEATURES keeps its anchor (/features#slug), which other pages link to. Some get a full showcase, the rest are listed below them.
const SHOWCASES = [
  { slug: "protocol-builder", icon: FlaskConical, tone: "cobalt", eyebrow: "Protocol", media: shot(SHOTS.protocol) },
  { slug: "literature-explorer", icon: BookOpen, tone: "violet", eyebrow: "Literature", media: shot(SHOTS.literature) },
  { slug: "data-studio", icon: BarChart3, tone: "teal", eyebrow: "Data analysis", media: shot(SHOTS.datastudio) },
  { slug: "sample-size", icon: Calculator, tone: "teal", eyebrow: "Sample size", media: shot(SHOTS.calculator) },
  { slug: "reference-manager", icon: Library, tone: "ocean", eyebrow: "References", media: shot(SHOTS.references) },
  { slug: "academic-editor", icon: FilePenLine, tone: "terracotta", eyebrow: "Writing", media: shot(SHOTS.editor) },
  { slug: "methodology-validation", icon: ShieldCheck, tone: "navy", eyebrow: "Methodology checks", media: shot(SHOTS.checks) },
] as const;

const CTA: Record<string, { label: string; href: string }[]> = { "sample-size": [{ label: "Open the calculator", href: "/calculator" }] };

/** The links under a showcase: the feature's own page or pages (lib/features/pages.ts), then any other action. */
const linksOf = (slug: string) => [...featurePagesFor(slug).map((p) => ({ label: `More about ${p.name}`, href: featureHref(p.slug) })), ...(CTA[slug] ?? [])];

const ALSO = [
  { slug: "meta-analysis", icon: Sigma, tone: "teal" },
  { slug: "data-linking", icon: GitMerge, tone: "ocean" },
  { slug: "reporting-checklists", icon: ListChecks, tone: "terracotta" },
  { slug: "questionnaire-builder", icon: ClipboardList, tone: "gold" },
  { slug: "data-collection", icon: ClipboardCheck, tone: "teal" },
  { slug: "screening", icon: ListFilter, tone: "violet" },
  { slug: "supervisor-review", icon: MessageSquareText, tone: "navy" },
  { slug: "teams", icon: Users, tone: "cobalt" },
  { slug: "pdf-library", icon: FileText, tone: "violet" },
  { slug: "ai-assistant", icon: BrainCircuit, tone: "cobalt" },
  { slug: "document-generation", icon: Files, tone: "terracotta" },
  { slug: "study-tracking", icon: Calendar, tone: "gold" },
] as const;

const WORKFLOW = [
  { icon: FlaskConical, label: "Design", note: "Protocol and methodology" },
  { icon: BookOpen, label: "Search", note: "Find the literature" },
  { icon: Library, label: "Organise", note: "References and PDFs" },
  { icon: BarChart3, label: "Collect and analyse", note: "Forms and Data Studio" },
  { icon: FilePenLine, label: "Write", note: "Manuscript and citations" },
  { icon: ClipboardCheck, label: "Track", note: "Milestones and deviations" },
];

export default function FeaturesPage() {
  return (
    <PageShell>
      <section aria-labelledby="page-title" className="bg-soft">
        <Container className="grid items-center gap-10 py-10 sm:py-14 lg:grid-cols-2 lg:gap-12">
          <div>
            <p className="type-eyebrow mb-2">Features</p>
            <h1 id="page-title" className="type-page">Everything you need to move research forward.</h1>
            <p className="type-lead mt-3">Enter your study once. Search, plan, analyse, write and track in one workspace, alone or with your supervisor and team.</p>
            <div className="mt-6"><ButtonLink href="/register">Start for free</ButtonLink></div>
          </div>
          <ResearchStack className="w-full max-w-[560px] lg:justify-self-end" />
        </Container>
      </section>

      <Section spacing="sm">
        <Container>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard icon={FlaskConical} tone="cobalt" title="Design your protocol" description="Guided sections from background and objectives to ethics, with a document to submit." href="#protocol-builder" />
          <FeatureCard icon={BookOpen} tone="violet" title="Search the literature" description="Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref, then save records to a study." href="#literature-explorer" />
          <FeatureCard icon={BarChart3} tone="teal" title="Collect and analyse data" description="Publish web forms, then run tests, regression, survival analysis and meta-analysis." href="#data-studio" />
          <FeatureCard icon={Library} tone="ocean" title="Manage references and PDFs" description="Import, tag, de-duplicate, annotate and search your sources." href="#reference-manager" />
          <FeatureCard icon={FilePenLine} tone="terracotta" title="Write and report" description="Dissertation and article in one editor, with track changes, live citations and reporting checklists." href="#academic-editor" />
          <FeatureCard icon={MessageSquareText} tone="navy" title="Get supervisor review" description="Comment threads by section, tasks, and a review decision from your supervisor." href="#supervisor-review" />
          <FeatureCard icon={Users} tone="gold" title="Work as a team" description="Shared projects, references, documents and chat for your research group." href="#teams" />
          <FeatureCard icon={BrainCircuit} tone="cobalt" title="Ask the AI assistant" description="Help grounded in your own project. Uses AI credits." href="#ai-assistant" />
        </div>
        </Container>
      </Section>

      <Section tone="soft">
        <Container>
        <SectionHeader title="The research workflow, in one place" lead="Each step feeds the next, so nothing is entered twice." />
        <div className="mt-8"><WorkflowSteps steps={WORKFLOW} /></div>
        </Container>
      </Section>

      <Section>
        <Container>
        <div className="space-y-20 sm:space-y-24">
          {SHOWCASES.map((s, i) => {
            const f = feature(s.slug);
            return (
              <FeatureShowcase
                key={s.slug} id={s.slug} icon={s.icon} tone={s.tone} eyebrow={s.eyebrow} title={f.name} description={f.summary}
                benefits={benefitsOf(s.slug)} reverse={i % 2 === 1} media={s.media}
                cta={linksOf(s.slug)}
              />
            );
          })}
        </div>
        </Container>
      </Section>

      <Section tone="soft">
        <Container>
        <SectionHeader title="Also included" />
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {ALSO.map((a) => {
            const f = feature(a.slug);
            return (
              <div key={a.slug} id={a.slug}>
                <ResearchModuleCard icon={a.icon} tone={a.tone} title={f.name} description={f.summary} href={a.slug === "questionnaire-builder" ? "/tools/questionnaire-builder" : "/register"} />
              </div>
            );
          })}
        </div>
        </Container>
      </Section>

      <CTASection
          title="Start with your idea."
          description="Calculators are free without an account. A free account gives you the full workspace and an introductory AI credit allowance."
          primary={{ label: "Start for free", href: "/register" }}
          secondary={{ label: "See pricing", href: "/pricing" }}
        />
    </PageShell>
  );
}
