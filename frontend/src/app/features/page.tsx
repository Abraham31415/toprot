import type { Metadata } from "next";
import { BarChart3, BookOpen, BrainCircuit, Calculator, Calendar, ClipboardCheck, ClipboardList, FilePenLine, FileText, FlaskConical, GitMerge, Library, ListChecks, MessageSquareText, ShieldCheck, Sigma, Users } from "lucide-react";
import { PageShell } from "@/components/marketing/ui";
import { ButtonLink } from "@/components/ds/button";
import { CTASection, FeatureCard, ResearchModuleCard } from "@/components/ds/card";
import { Container, PageHeader, Section, SectionHeader } from "@/components/ds/layout";
import { FeatureShowcase, ProductScreenshot, WorkflowSteps } from "@/components/ds/showcase";
import { DataStudioMethods } from "@/components/marketing/data-studio-methods";
import { FEATURES } from "@/lib/site";
import { SHOTS, type Shot } from "@/lib/screenshots";

const shot = (s: Shot) => <ProductScreenshot {...s} sizes="(min-width: 1024px) 560px, 100vw" />;

export const metadata: Metadata = {
  title: "Features",
  description:
    "Protocol builder, methodology checks, Data Studio statistics and meta-analysis, sample size calculators, questionnaire builder, literature explorer, reference manager, PDF library, writing editor, reporting checklists, supervisor review, Teams and an AI research assistant in ToProt.",
  alternates: { canonical: "/features" },
};

const feature = (slug: string) => FEATURES.find((f) => f.slug === slug)!;

// Every feature in FEATURES keeps its anchor (/features#slug), which other pages link to. Some get a full showcase, the rest are listed below them.
// Data Studio has no real screenshot yet, so its showcase lists the analyses from the method registry instead of a picture.
const SHOWCASES = [
  { slug: "protocol-builder", icon: FlaskConical, tone: "cobalt", eyebrow: "Protocol", media: shot(SHOTS.protocol) },
  { slug: "literature-explorer", icon: BookOpen, tone: "violet", eyebrow: "Literature", media: shot(SHOTS.literature) },
  { slug: "data-studio", icon: BarChart3, tone: "teal", eyebrow: "Data analysis", media: <DataStudioMethods /> },
  { slug: "sample-size", icon: Calculator, tone: "teal", eyebrow: "Sample size", media: shot(SHOTS.calculator) },
  { slug: "reference-manager", icon: Library, tone: "ocean", eyebrow: "References", media: shot(SHOTS.references) },
  { slug: "academic-editor", icon: FilePenLine, tone: "terracotta", eyebrow: "Writing", media: shot(SHOTS.editor) },
  { slug: "methodology-validation", icon: ShieldCheck, tone: "navy", eyebrow: "Methodology checks", media: shot(SHOTS.checks) },
] as const;

const CTA: Record<string, { label: string; href: string }> = { "sample-size": { label: "Open the calculator", href: "/calculator" } };

const ALSO = [
  { slug: "meta-analysis", icon: Sigma, tone: "teal" },
  { slug: "data-linking", icon: GitMerge, tone: "ocean" },
  { slug: "reporting-checklists", icon: ListChecks, tone: "terracotta" },
  { slug: "questionnaire-builder", icon: ClipboardList, tone: "gold" },
  { slug: "supervisor-review", icon: MessageSquareText, tone: "navy" },
  { slug: "teams", icon: Users, tone: "cobalt" },
  { slug: "pdf-library", icon: FileText, tone: "violet" },
  { slug: "ai-assistant", icon: BrainCircuit, tone: "cobalt" },
  { slug: "document-generation", icon: ClipboardCheck, tone: "terracotta" },
  { slug: "study-tracking", icon: Calendar, tone: "gold" },
] as const;

const WORKFLOW = [
  { icon: FlaskConical, label: "Design", note: "Protocol and methodology" },
  { icon: BookOpen, label: "Search", note: "Find the literature" },
  { icon: Library, label: "Organise", note: "References and PDFs" },
  { icon: Calculator, label: "Analyse", note: "Sample size and Data Studio" },
  { icon: FilePenLine, label: "Write", note: "Manuscript and citations" },
  { icon: ClipboardCheck, label: "Track", note: "Milestones and deviations" },
];

export default function FeaturesPage() {
  return (
    <PageShell>
      <PageHeader
        eyebrow="Features"
        title="Everything you need to move research forward."
        lead="Enter your study once. Search, plan, analyse, write and track in one workspace, alone or with your supervisor and team."
        actions={<><ButtonLink href="/register">Start for free</ButtonLink><ButtonLink href="/examples" variant="secondary">Explore the sample study</ButtonLink></>}
      />

      <Section spacing="sm">
        <Container>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FeatureCard icon={FlaskConical} tone="cobalt" title="Design your protocol" description="Guided sections for objectives, population, variables, statistics and ethics." href="#protocol-builder" />
          <FeatureCard icon={BookOpen} tone="violet" title="Search the literature" description="Search OpenAlex, PubMed and Crossref, then save records to a study." href="#literature-explorer" />
          <FeatureCard icon={BarChart3} tone="teal" title="Analyse your data" description="Upload a dataset and run tests, regression, survival analysis and meta-analysis." href="#data-studio" />
          <FeatureCard icon={Library} tone="ocean" title="Manage references and PDFs" description="Import, tag, de-duplicate, annotate and search your sources." href="#reference-manager" />
          <FeatureCard icon={FilePenLine} tone="terracotta" title="Write and report" description="An editor with a live bibliography, plus CONSORT, STROBE and PRISMA checklists." href="#academic-editor" />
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
                benefits={f.details} reverse={i % 2 === 1} media={s.media}
                cta={CTA[s.slug] ?? { label: "Read the guide", href: "/docs" }}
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
