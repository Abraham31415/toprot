import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Calendar, ChevronDown, ClipboardCheck, FileText, Files, GitMerge, ListFilter, ShieldCheck, Users } from "lucide-react";
import { PageShell } from "@/components/marketing/ui";
import { AnswerGlance, PointSources } from "@/components/marketing/features/ai-assistant";
import { ReportCharts } from "@/components/marketing/features/data-studio";
import { Reviewed, UpdatesItself } from "@/components/marketing/features/dissertation-builder";
import { DarkBand, Panel, PanelGrid } from "@/components/marketing/features/kit";
import { Checklist, TheArticle } from "@/components/marketing/features/manuscript-builder";
import { CitedTwoWays, DetailList, Details, PooledTrials, SearchResults } from "@/components/marketing/features/overview";
import { ProtocolGlance, SizeForEachObjective } from "@/components/marketing/features/protocol-builder";
import { SurveyGlance } from "@/components/marketing/features/questionnaire-builder";
import { ResearchStack } from "@/components/marketing/research-stack";
import { ButtonLink } from "@/components/ds/button";
import { CTASection } from "@/components/ds/card";
import { IconWrapper, type Tone } from "@/components/ds/icons";
import { Container, Section } from "@/components/ds/layout";
import { connectionsOn } from "@/lib/features/connections";
import { featureHref, featurePagesFor } from "@/lib/features/pages";
import { FEATURES } from "@/lib/site";

export const metadata: Metadata = {
  title: "Features: Protocol Builder, Statistics and References",
  description:
    "Protocol builder, sample size and statistics, Data Studio, literature search, reference manager, writing editor, supervisor review and an AI assistant.",
  alternates: { canonical: "/features" },
};

// Every feature in FEATURES keeps its anchor (/features#slug), which other pages link to. The larger ones are drawn, in the order of a
// study; the rest are cards that open. A feature with a page of its own links to it, and the others fold their details.

const feature = (slug: string) => FEATURES.find((f) => f.slug === slug)!;

/** What opens under a feature. Integrations are named only while they are switched on (lib/features/connections.ts), so the page never offers one that is not. */
function detailsOf(slug: string): string[] {
  const { details = [] } = feature(slug);
  const { zoteroSync, drives } = connectionsOn();
  if (slug === "reference-manager" && zoteroSync) {
    const sync = "Connect a project to your Zotero library to pull changes in and send references back. Mendeley and EndNote are supported through their file exports.";
    return [...details.slice(0, 2), sync, ...details.slice(2)];
  }
  if (slug === "academic-editor" && drives.length > 0) return details.map((d, i) => (i === 1 ? `${d} You can also save documents to ${drives.join(" or ")}.` : d));
  return details;
}

type To = { label: string; href: string };
const Go = ({ label, href }: To) => (
  <p className="mt-2.5"><Link href={href} className="group inline-flex items-center gap-1 rounded-sm text-sm font-medium text-primary hover:underline">{label}<ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" /></Link></p>
);
/** The links to a feature's own page or pages (lib/features/pages.ts). */
const pagesOf = (slug: string): To[] => featurePagesFor(slug).map((p) => ({ label: `More about ${p.name}`, href: featureHref(p.slug) }));

/** A part of a study: a heading, one sentence and the drawn features. */
function Part({ title, lead, id, more, children }: { title: string; lead: string; id?: string; more?: ReactNode; children: ReactNode }) {
  return (
    <Section id={id}>
      <Container>
        <h2 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">{title}</h2>
        <p className="type-lead mt-2 max-w-2xl">{lead}</p>
        {more}
        <div className="mt-8 lg:mt-10"><PanelGrid>{children}</PanelGrid></div>
      </Container>
    </Section>
  );
}

function Drawn({ slug, tone, span, to = pagesOf(slug), children }: { slug: string; tone: Tone; span: 5 | 7; to?: To[]; children: ReactNode }) {
  const f = feature(slug), details = detailsOf(slug);
  return (
    <Panel id={slug} level="h3" point={{ title: f.name, text: f.summary }} tone={tone} span={span} more={<>{to.map((l) => <Go key={l.href} {...l} />)}{details.length > 0 && <Details about={f.name} items={details} />}</>}>
      {children}
    </Panel>
  );
}

const ALSO = [
  { slug: "pdf-library", icon: FileText, tone: "violet" },
  { slug: "screening", icon: ListFilter, tone: "violet" },
  { slug: "methodology-validation", icon: ShieldCheck, tone: "navy" },
  { slug: "document-generation", icon: Files, tone: "terracotta" },
  { slug: "data-collection", icon: ClipboardCheck, tone: "teal" },
  { slug: "data-linking", icon: GitMerge, tone: "ocean" },
  { slug: "study-tracking", icon: Calendar, tone: "gold" },
  { slug: "teams", icon: Users, tone: "cobalt" },
] as const;

export default function FeaturesPage() {
  const [dissertation, manuscript] = pagesOf("academic-editor"), [assistant] = pagesOf("ai-assistant"), pooling = feature("meta-analysis");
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

      <Part title="Find the evidence" lead="Save a paper once, then cite it in every document of the study.">
        <Drawn slug="literature-explorer" tone="ocean" span={7} to={[{ label: "Try a search", href: "/literature" }]}><SearchResults /></Drawn>
        <Drawn slug="reference-manager" tone="ocean" span={5} to={[{ label: "Try the free Citation Formatter", href: "/citations" }]}><CitedTwoWays /></Drawn>
      </Part>

      <Part title="Plan the study" lead="Each objective takes its variables, sample size and planned analysis into the next stage.">
        <Drawn slug="protocol-builder" tone="violet" span={7}><ProtocolGlance /></Drawn>
        <Drawn slug="sample-size" tone="violet" span={5} to={[{ label: "Open the free calculator", href: "/calculator" }]}><SizeForEachObjective /></Drawn>
      </Part>

      <Part title="Collect and analyse" lead="The analyses you planned are ready to run when the answers come in.">
        <Drawn slug="questionnaire-builder" tone="gold" span={5} to={[{ label: "More about Questionnaire Builder", href: "/tools/questionnaire-builder" }]}><SurveyGlance /></Drawn>
        <Drawn slug="data-studio" tone="teal" span={7}><ReportCharts /></Drawn>
      </Part>

      <DarkBand labelledBy="meta-analysis">
        <Container className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)] lg:gap-14">
          <div>
            <h2 id="meta-analysis" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">{pooling.name}</h2>
            <p className="mt-3 max-w-md text-base leading-relaxed text-white/75">{pooling.summary}</p>
            <Details dark about={pooling.name} items={detailsOf("meta-analysis")} />
          </div>
          <PooledTrials />
        </Container>
      </DarkBand>

      <Part id="academic-editor" title="Write it up" lead={feature("academic-editor").summary} more={<Details about={feature("academic-editor").name} items={detailsOf("academic-editor")} />}>
        <Panel level="h3" point={{ title: "Dissertation Builder", text: "Chapters start from your protocol, and linked results are updated when the analysis changes." }} tone="terracotta" span={7} more={<Go {...dissertation} />}><UpdatesItself /></Panel>
        <Panel level="h3" point={{ title: "Manuscript Builder", text: "Each heading of the article takes the matching chapter of your report." }} tone="cobalt" span={5} more={<Go {...manuscript} />}><TheArticle /></Panel>
      </Part>

      <Part title="Check and review" lead="See what is missing before a committee, an examiner or a journal does.">
        <Drawn slug="supervisor-review" tone="navy" span={7}><Reviewed brief /></Drawn>
        <Drawn slug="reporting-checklists" tone="navy" span={5}><Checklist /></Drawn>
      </Part>

      <Part id="ai-assistant" title="Ask as you work" lead={feature("ai-assistant").summary}>
        <Panel level="h3" point={{ title: "Ask the literature", text: "An answer from published abstracts, with a quote for each statement. One question is free." }} tone="cobalt" span={7} more={<Go {...assistant} />}><AnswerGlance /></Panel>
        <Panel level="h3" point={{ title: "Ask about your own work", text: "Eleven tasks, from sharpening a question to editing a manuscript. Each point shows where it comes from." }} tone="cobalt" span={5}><PointSources /></Panel>
      </Part>

      <Section tone="soft">
        <Container>
          <h2 className="type-section">Also included</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ALSO.map(({ slug, icon, tone }) => {
              const f = feature(slug);
              return (
                <details key={slug} id={slug} className="group rounded-card border border-line bg-surface shadow-card target:border-primary">
                  <summary className="flex cursor-pointer list-none items-start gap-3.5 rounded-card p-5 [&::-webkit-details-marker]:hidden">
                    <IconWrapper icon={icon} tone={tone} />
                    <div className="min-w-0 flex-1"><h3 className="text-base font-semibold leading-snug text-ink">{f.name}</h3><p className="type-support mt-1">{f.summary}</p></div>
                    <ChevronDown aria-hidden="true" className="mt-1 h-4 w-4 flex-none text-ink-muted transition group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <DetailList items={detailsOf(slug)} className="border-t border-line px-5 py-4 pl-10 text-ink-soft" />
                </details>
              );
            })}
          </div>
        </Container>
      </Section>

      <CTASection
        title="Start with your idea."
        description="A free account gives you the full workspace and an introductory AI credit allowance."
        primary={{ label: "Start for free", href: "/register" }}
        secondary={{ label: "See pricing", href: "/pricing" }}
      />
    </PageShell>
  );
}
