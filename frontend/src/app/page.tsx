import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BarChart3, ClipboardList, FlaskConical, GraduationCap, Newspaper } from "lucide-react";
import { JsonLd, PageShell } from "@/components/marketing/ui";
import { ButtonLink } from "@/components/ds/button";
import { CTASection, FeaturedToolCard } from "@/components/ds/card";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { FeatureShowcase, ProductScreenshot } from "@/components/ds/showcase";
import { TOOL_ICONS } from "@/components/tools/tool-icons";
import { SHOTS } from "@/lib/screenshots";
import { DIR_CATEGORIES, FEATURED } from "@/lib/tools/directory-core";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOCIAL_LINKS } from "@/lib/site";
import { getCurrentProfile } from "@/lib/supabase/profile";

export const metadata: Metadata = {
  title: { absolute: "ToProt | Research Protocol & Study Design Platform" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

// The five stages of a research project (reorganisation plan). Each has one line here and one showcase below.
const STAGES = [
  { n: 1, title: "Research project", line: "Name the study and pick its design. The design sets which stages it goes through.", icon: FlaskConical },
  { n: 2, title: "Full protocol builder", line: "Background, objectives, sample size, methods and a literature review chapter, then the protocol document to edit and download for your ethics committee.", icon: ClipboardList },
  { n: 3, title: "Research execution", line: "Collect data with web forms and public links, then clean and analyse it in Data Studio.", icon: BarChart3 },
  { n: 4, title: "Dissertation builder", line: "Write the dissertation or report from your approved protocol, with results placed by objective.", icon: GraduationCap },
  { n: 5, title: "Manuscript builder", line: "Cut a journal article from your report, check it against a reporting guideline and export it.", icon: Newspaper },
];

export default async function Home() {
  const profile = await getCurrentProfile();
  if (profile) {
    if (!profile.role) redirect("/onboarding");
    redirect(profile.role === "supervisor" ? "/supervisor" : "/dashboard");
  }
  const toneOf = (id: string) => DIR_CATEGORIES.find((c) => c.id === id)!.tone;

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

      <section className="border-b border-line bg-surface">
        <Container className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2">
          <div>
            <p className="type-eyebrow mb-4">Free to start</p>
            <h1 className="type-hero">From research idea to publication.</h1>
            <p className="type-lead mt-5 max-w-xl">
              Plan your study, write the protocol, collect and analyse your data, then write your dissertation and your paper, in one workspace.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/register" size="lg">Start researching free</ButtonLink>
              <ButtonLink href="/tools" variant="secondary" size="lg">Explore research tools</ButtonLink>
            </div>
          </div>
          <ProductScreenshot {...SHOTS.protocol} priority />
        </Container>
      </section>

      <Section>
        <Container>
          <SectionHeader title="Five stages, from idea to publication" lead="Enter your study once and each stage builds on the last. No stage is locked: open any of them when you need it." />
          <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {STAGES.map((st) => (
              <li key={st.n} className="rounded-card border border-line bg-surface p-4">
                <p className="type-eyebrow flex items-center gap-2 !text-[0.75rem]"><st.icon className="h-4 w-4" aria-hidden="true" />Stage {st.n}</p>
                <h3 className="mt-2 font-semibold text-ink">{st.title}</h3>
                <p className="type-support mt-1">{st.line}</p>
              </li>
            ))}
          </ol>
          <p className="type-support mt-6 max-w-3xl">
            Your study design sets the path. A primary study goes through all five stages. A systematic review writes its protocol and then a review report. A case report or narrative review goes straight to the manuscript. A secondary analysis of existing data skips data collection. The Literature Explorer, your PDF library and the free tools sit outside projects, in the main menu.
          </p>
        </Container>
      </Section>

      <Section tone="white">
        <Container>
          <div className="space-y-20 sm:space-y-24">
            <FeatureShowcase
              icon={FlaskConical} tone="cobalt" eyebrow="Stage 1: Research project" title="Start from your study design"
              description="Name the study and choose its design. ToProt shows the stages that design needs. Search the literature and file the papers you find under the project."
              benefits={["Your dashboard lists what needs you across your projects", "A documents area for every project, with files from your device, Google Drive or OneDrive", "Supervisors optional: nothing waits on one"]}
              cta={{ label: "See how it works", href: "/how-it-works" }} media={<ProductScreenshot {...SHOTS.literature} />}
            />
            <FeatureShowcase
              icon={ClipboardList} tone="violet" eyebrow="Stage 2: Full protocol builder" title="A protocol your ethics committee can read"
              description="Fill structured sections once, with checks as you go. The protocol document is built in the writing editor, where you edit it in your own words before you download it for submission."
              benefits={["Sample size per objective, with the formula for each", "Background drafted only from papers you filed, with AI labels", "A conceptual framework builder and a literature review chapter", "Optional supervisor review, and a mark when the ethics committee approves"]}
              cta={{ label: "See the protocol builder", href: "/features#protocol-builder" }} reverse media={<ProductScreenshot {...SHOTS.protocol} />}
            />
            <FeatureShowcase
              icon={BarChart3} tone="teal" eyebrow="Stage 3: Research execution" title="Collect your data, then analyse it"
              description="Publish a questionnaire as a web form or a public link, watch the responses come in, and turn them into a dataset traced back to your objectives and variables. Then analyse it in Data Studio."
              benefits={["Web entry for your team and public links for respondents", "REDCap, Stata and SPSS import and export", "Each analysis states its assumptions, with tables and charts to export"]}
              cta={{ label: "See Data Studio", href: "/features#data-studio" }} media={<ProductScreenshot {...SHOTS.datastudio} />}
            />
            <FeatureShowcase
              icon={GraduationCap} tone="terracotta" eyebrow="Stage 4: Dissertation builder" title="Your dissertation, from the approved protocol"
              description="Start the dissertation, review report or study report from the protocol version your ethics committee approved, then place your results objective by objective."
              benefits={["Linked tables and figures that update when your data change", "Amendments and deviations placed from the project", "Word export, or save to Google Drive or OneDrive"]}
              cta={{ label: "See the writing editor", href: "/features#academic-editor" }} reverse media={<ProductScreenshot {...SHOTS.editor} />}
            />
            <FeatureShowcase
              icon={Newspaper} tone="cobalt" eyebrow="Stage 5: Manuscript builder" title="Cut the article from your report"
              description="Choose a journal article template and ToProt fills each heading from the matching chapter of your report, ready for you to shorten. Case reports and narrative reviews start here directly."
              benefits={["Reporting checklists such as CONSORT 2025, STROBE and PRISMA", "Citations from your references, with Zotero and EndNote import", "Word counts against the template and the journal's limits"]}
              cta={{ label: "See writing and reporting", href: "/features#academic-editor" }} media={<ProductScreenshot {...SHOTS.references} />}
            />
          </div>
        </Container>
      </Section>

      <Section tone="soft">
        <Container>
          <SectionHeader title="Free tools" lead="The calculators need no account, and every one shows its formula, steps, assumptions and references. The Questionnaire Builder needs a free account." action={<ButtonLink href="/tools" variant="secondary">All research tools</ButtonLink>} />
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED.map((f) => (
              <li key={f.slug}><FeaturedToolCard icon={TOOL_ICONS[f.icon]} tone={toneOf(f.category)} label={f.label} description={f.blurb} href={f.href} /></li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section>
        <Container width="narrow" className="text-center">
          <h2 className="type-section">Free to start. Pro when you need more.</h2>
          <p className="type-lead mx-auto mt-3 max-w-xl">Research tools and the workspace are free. Pro adds more projects, regression and meta-analysis in Data Studio, the full AI research assistant and a monthly AI credit allowance.</p>
          <div className="mt-6"><ButtonLink href="/pricing" variant="secondary" size="lg">See pricing</ButtonLink></div>
        </Container>
      </Section>

      <CTASection title="Start with your idea." description="Create a free account and build your first protocol in minutes." primary={{ label: "Start researching free", href: "/register" }} />
    </PageShell>
  );
}
