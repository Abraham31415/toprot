import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRightFromLine, ArrowRightToLine, Cable, Check, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { JsonLd, PageShell } from "@/components/marketing/ui";
import { ScreenClip } from "@/components/marketing/home/clip";
import { ProjectStages } from "@/components/marketing/project-stages";
import { TOOL_ICONS } from "@/components/tools/tool-icons";
import { Breadcrumbs } from "@/components/ds/breadcrumbs";
import { ButtonLink } from "@/components/ds/button";
import { Card, CTASection, ResearchModuleCard, ToolCard } from "@/components/ds/card";
import { IconWrapper, TONES } from "@/components/ds/icons";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { Accordion } from "@/components/ds/pricing";
import { connectionsOn } from "@/lib/features/connections";
import { FEATURE_PAGES, featureHref, getFeaturePage, relatedFeatures, worksWithNow } from "@/lib/features/pages";
import { PROJECT_STAGES, STAGE_PATHS, stageAround } from "@/lib/features/stages";
import { DIRECTORY, DIR_CATEGORIES } from "@/lib/tools/directory";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// One public page for each main feature. The text is in lib/features/pages.ts. All pages are built with the site, and any other address
// under /features is a 404.
export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

// A feature works inside a project, so every sign-up button here starts one: a new account opens on the form for its first project.
const START = { label: "Start a free project", href: "/register" };

/** The tool directory's entry for a public address. A landing page and the calculator it runs share one address, so the landing page's own entry comes first. */
const toolAt = (slug: string) => DIRECTORY.find((d) => d.slug === slug) ?? DIRECTORY.find((d) => d.href === `/tools/${slug}`);

/** One side of a hand-off, or what the feature works with: a small label, a name and a list. */
function Handoff({ icon: Icon, label, name, marked = true, children }: { icon: LucideIcon; label: string; name: string; marked?: boolean; children: ReactNode }) {
  return (
    <Card>
      <h3 className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 flex-none text-primary" strokeWidth={1.9} aria-hidden="true" />
        <span>
          <span className="type-support block">{label}</span>{" "}
          <span className="type-card block">{name}</span>
        </span>
      </h3>
      <ul className={`mt-4 space-y-3 sm:pl-8 ${marked ? "list-disc pl-5 marker:text-ink-muted" : ""}`}>{children}</ul>
    </Card>
  );
}

export function generateStaticParams() {
  return FEATURE_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = getFeaturePage((await params).slug);
  if (!p) return {};
  const path = featureHref(p.slug);
  const shared = `${p.title} | ${SITE_NAME}`;
  return {
    title: p.title,
    description: p.description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, title: shared, description: p.description, url: path },
    twitter: { card: "summary_large_image", title: shared, description: p.description },
  };
}

export default async function FeaturePage({ params }: Props) {
  const p = getFeaturePage((await params).slug);
  if (!p) notFound();
  const url = `${SITE_URL}${featureHref(p.slug)}`;
  const calculators = p.calculators.flatMap((slug) => toolAt(slug) ?? []);
  const { stage, before, after } = stageAround(p.stage);

  return (
    <PageShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: `${SITE_NAME} ${p.name}`,
          url,
          description: p.description,
          applicationCategory: "EducationalApplication",
          operatingSystem: "Web",
          featureList: p.does.map((d) => d.title),
          screenshot: `${SITE_URL}${p.clip.poster}`,
          isPartOf: { "@type": "WebApplication", name: SITE_NAME, url: SITE_URL },
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Features", item: `${SITE_URL}/features` },
            { "@type": "ListItem", position: 2, name: p.name, item: url },
          ],
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />

      <section aria-labelledby="page-title" className="bg-soft">
        <Container className="pb-10 pt-5 sm:pb-14 sm:pt-6">
          <Breadcrumbs items={[{ label: "Features", href: "/features" }, { label: p.name }]} />
          <div className="mt-6 grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-12">
            <div>
              <p className={`type-eyebrow mb-3 flex items-center gap-2 !text-[0.75rem] ${TONES[p.tone].ink}`}>
                <IconWrapper icon={p.icon} tone={p.tone} size="sm" />
                {p.name}
              </p>
              <h1 id="page-title" className="type-page">{p.h1}</h1>
              <p className="type-lead mt-3">{p.lead}</p>
              <p className="type-support mt-4">
                Stage {stage.n} of {PROJECT_STAGES.length} in a ToProt project. <a href="#fits" className="font-medium text-primary underline underline-offset-2">See how it connects</a>
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <ButtonLink href={START.href}>{START.label}</ButtonLink>
                <ButtonLink href="/pricing" variant="secondary">Compare plans</ButtonLink>
              </div>
              <p className="type-caption mt-3">A free account needs no payment details.</p>
            </div>
            <div className="min-w-0">
              <ScreenClip clip={p.clip} />
              <p className="type-caption mt-2">{p.clip.label} Recorded in the app with a fictional study.</p>
            </div>
          </div>
        </Container>
      </section>

      <Section labelledBy="does-title">
        <Container>
          <SectionHeader id="does-title" title={`What ${p.name} does`} />
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {p.does.map((d) => (
              <li key={d.title}>
                <h3 className="type-card flex items-center gap-3"><IconWrapper icon={d.icon} tone={p.tone} size="sm" />{d.title}</h3>
                <p className="type-body mt-2">{d.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section tone="soft" id="fits" labelledBy="fits-title">
        <Container>
          <SectionHeader id="fits-title" title="Where this fits in your study" lead={p.fits} />
          <ProjectStages current={p.stage} />
          <div className="mt-10 grid gap-4 lg:grid-cols-2">
            <div className="grid gap-4">
              {before && (
                <Handoff icon={ArrowRightToLine} label="Starts from" name={before.name}>
                  {p.comesIn.map((t) => <li key={t} className="type-body">{t}</li>)}
                </Handoff>
              )}
              <Handoff icon={ArrowRightFromLine} label={after ? "Passes on to" : "Goes out to"} name={after?.name ?? "Your journal"}>
                {p.goesOn.map((t) => <li key={t} className="type-body">{t}</li>)}
              </Handoff>
            </div>
            <Handoff icon={Cable} label="Works with" name="Your other software and files" marked={false}>
              {worksWithNow(p, connectionsOn()).map((w) => (
                <li key={w.name} className="type-body"><span className="block font-medium text-ink">{w.name}</span>{" "}{w.text}</li>
              ))}
            </Handoff>
          </div>
          <div className="mt-8 flex flex-col items-start gap-x-6 gap-y-4 sm:flex-row sm:items-center">
            <ButtonLink href={START.href} className="flex-none">{START.label}</ButtonLink>
            <p className="type-support max-w-3xl text-pretty">{STAGE_PATHS}</p>
          </div>
        </Container>
      </Section>

      <Section tone="white">
        <Container className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <section aria-labelledby="when-title">
            <h2 id="when-title" className="type-section">When to use it</h2>
            <ul className="mt-6 space-y-3.5">
              {p.whenToUse.map((w) => (
                <li key={w} className="type-body flex items-start gap-2.5">
                  <Check className="mt-1 h-4 w-4 flex-none text-teal-ink" aria-hidden="true" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="how-title">
            <h2 id="how-title" className="type-section">How it works</h2>
            <ol className="mt-6 space-y-6">
              {p.steps.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span aria-hidden="true" className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">{i + 1}</span>
                  <div className="min-w-0 pt-0.5">
                    <h3 className="type-card">{s.title}</h3>
                    <p className="type-body mt-1">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </Container>
      </Section>

      <Section labelledBy="faq-title">
        <Container width="narrow">
          <SectionHeader id="faq-title" title="Frequently asked questions" />
          <Accordion items={p.faqs} />
        </Container>
      </Section>

      <Section tone="soft" labelledBy="related-title">
        <Container>
          <SectionHeader id="related-title" title="Related features" />
          <div className="grid gap-3 sm:grid-cols-2">
            {relatedFeatures(p).map((f) => <ResearchModuleCard key={f.href} icon={f.icon} tone={f.tone} title={f.name} description={f.line} href={f.href} />)}
          </div>
          <h2 className="type-section mt-12">Free calculators and tools</h2>
          <p className="type-body mt-2">These work without an account.</p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {calculators.map((c) => (
              <li key={c.slug}>
                <ToolCard icon={TOOL_ICONS[c.icon]} tone={DIR_CATEGORIES.find((d) => d.id === c.category)!.tone} label={c.label} fullName={c.fullName} description={c.blurb} href={c.href} />
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <CTASection
        title={p.closing}
        description="Create a free account, name your project and choose its study design. No payment details needed."
        primary={START}
        secondary={{ label: "See all features", href: "/features" }}
      />
    </PageShell>
  );
}
