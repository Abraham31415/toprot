import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FEATURE_VISUALS } from "@/components/marketing/features";
import { PlanStrip } from "@/components/marketing/features/plan-strip";
import { ScreenClip } from "@/components/marketing/home/clip";
import { START, StudyFit } from "@/components/marketing/study-fit";
import { JsonLd, PageShell } from "@/components/marketing/ui";
import { TOOL_ICONS } from "@/components/tools/tool-icons";
import { Breadcrumbs } from "@/components/ds/breadcrumbs";
import { ButtonLink } from "@/components/ds/button";
import { CTASection } from "@/components/ds/card";
import { IconWrapper, TONES, type Tone } from "@/components/ds/icons";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { Accordion } from "@/components/ds/pricing";
import { FEATURE_PAGES, featureHref, getFeaturePage, relatedFeatures } from "@/lib/features/pages";
import { PROJECT_STAGES, stageAround } from "@/lib/features/stages";
import { DIRECTORY, DIR_CATEGORIES } from "@/lib/tools/directory";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// One public page for each main feature, and one for the AI assistant that works beside them. The text is in lib/features/pages.ts and the drawings in components/marketing/features. All
// pages are built with the site, and any other address under /features is a 404.
export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

/** The tool directory's entry for a public address. A landing page and the calculator it runs share one address, so the landing page's own entry comes first. */
const toolAt = (slug: string) => DIRECTORY.find((d) => d.slug === slug) ?? DIRECTORY.find((d) => d.href === `/tools/${slug}`);

/** A small link with its icon, for the features and tools that go with this one. */
function LinkPill({ href, icon: Icon, tone, children }: { href: string; icon: LucideIcon; tone: Tone; children: ReactNode }) {
  return (
    <Link href={href} className={`inline-flex min-h-11 items-center gap-2.5 rounded-full border border-line bg-surface px-4 text-sm font-medium text-ink shadow-card transition ${TONES[tone].hover}`}>
      <Icon className={`h-4 w-4 flex-none ${TONES[tone].ink}`} strokeWidth={1.9} aria-hidden="true" />{children}
    </Link>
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
  const stage = p.stage === "every" ? null : stageAround(p.stage).stage, { Top, Hero, Panels } = FEATURE_VISUALS[p.slug];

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
          ...(p.clip ? { screenshot: `${SITE_URL}${p.clip.poster}` } : {}),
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

      {Top ? <Top page={p} /> : (
      <section aria-labelledby="page-title" className="bg-[linear-gradient(to_bottom,var(--color-soft)_60%,var(--color-canvas)_60%)]">
        <Container className="pt-5 sm:pt-6">
          <Breadcrumbs items={[{ label: "Features", href: "/features" }, { label: p.name }]} />
          <div className="mt-8 grid gap-x-12 gap-y-6 lg:mt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
            <div>
              <p className="mb-4 flex items-center gap-2.5 text-[15px] font-semibold text-ink"><IconWrapper icon={p.icon} tone={p.tone} size="sm" className="!bg-surface" />{p.name}</p>
              <h1 id="page-title" className="type-hero">{p.h1}</h1>
            </div>
            <div>
              <p className="type-lead">{p.lead}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <ButtonLink href={START.href} size="lg">{START.label}</ButtonLink>
                <ButtonLink href="/pricing" variant="secondary" size="lg">Compare plans</ButtonLink>
              </div>
              <p className="type-support mt-4">
                {stage ? `Stage ${stage.n} of ${PROJECT_STAGES.length} in a project` : "Works at every stage of a project"}: <a href="#fits" className="font-medium text-primary underline underline-offset-2">see how it connects</a>
              </p>
            </div>
          </div>
          <div className="mt-10 lg:mt-14"><Hero /></div>
        </Container>
      </section>
      )}

      <Panels page={p} />

      <Section tone="white" labelledBy="how-title">
        <Container>
          <h2 id="how-title" className="type-section text-center">{p.clip ? "See it in the app" : "How it works"}</h2>
          {p.clip && <div className="mx-auto mt-8 max-w-[60rem]"><ScreenClip clip={p.clip} /></div>}
          <ol className="mt-10 grid gap-x-6 gap-y-6 sm:grid-cols-2 lg:grid-cols-5">
            {p.steps.map((s, i) => (
              <li key={s.title} className="flex gap-3 lg:block">
                <span aria-hidden="true" className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-navy text-[13px] font-semibold text-white">{i + 1}</span>
                <div className="lg:mt-3"><h3 className="type-card">{s.title}</h3><p className="type-support mt-1">{s.text}</p></div>
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      <Section tone="soft" id="fits" labelledBy="fits-title">
        <Container>
          <SectionHeader id="fits-title" title="Where this fits in your study" lead={p.fits} />
          <StudyFit place={p} feature={p} />
        </Container>
      </Section>

      <Section labelledBy="faq-title">
        <Container className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <h2 id="faq-title" className="type-section">Questions people ask</h2>
          <Accordion items={p.faqs} />
        </Container>
      </Section>

      <Section tone="white" labelledBy="related-title">
        <Container className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12">
          <div>
            <h2 id="related-title" className="type-card">Related features</h2>
            <ul className="mt-4 space-y-3">
              {relatedFeatures(p).map((f) => <li key={f.href}><LinkPill href={f.href} icon={f.icon} tone={f.tone}>{f.name}</LinkPill></li>)}
            </ul>
          </div>
          <div>
            <h2 className="type-card">Free calculators and tools</h2>
            <ul className="mt-4 flex flex-wrap gap-3">
              {calculators.map((c) => <li key={c.slug}><LinkPill href={c.href!} icon={TOOL_ICONS[c.icon]} tone={DIR_CATEGORIES.find((d) => d.id === c.category)!.tone}>{c.fullName ?? c.label}</LinkPill></li>)}
            </ul>
          </div>
        </Container>
      </Section>

      <PlanStrip page={p} />

      <CTASection
        title={p.closing}
        description="Create a free account, name your project and choose its study design."
        primary={START}
        secondary={{ label: "See all features", href: "/features" }}
      />
    </PageShell>
  );
}
