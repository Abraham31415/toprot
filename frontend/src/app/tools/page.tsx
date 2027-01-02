import type { Metadata } from "next";
import { Container, JsonLd, PageShell } from "@/components/marketing/ui";
import { ToolDirectory } from "@/components/tools/tool-directory";
import { CALCULATORS } from "@/lib/tools/registry";
import { DIRECTORY } from "@/lib/tools/directory";
import { publicSlugFor } from "@/lib/tools/aliases";
import { SignedInFrame } from "@/components/app/signed-in-frame";
import { SITE_URL } from "@/lib/site";
import { getCurrentProfile } from "@/lib/supabase/profile";

// Visitors get the opening the Literature Explorer has; someone at work in the app gets the directory alone.
const HERO = {
  title: "Research Toolkit",
  accent: "for your study",
  lead: "Calculators and builders for research design, statistics and evidence, each with its formula, steps and references. Search by name, or describe your study.",
  examples: ["compare prevalence between two clinics", "sample size for a survey", "odds ratio"],
};

export const metadata: Metadata = {
  title: "Free Research Calculators: Sample Size, Statistics, Epi",
  description:
    "Free research calculators for sample size, power, statistical tests, epidemiology and diagnostic accuracy, each with formula, steps and references.",
  alternates: { canonical: "/tools" },
};

export default async function ToolsPage() {
  const visitor = !(await getCurrentProfile())?.role;
  return (
    <SignedInFrame>
    <PageShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "ToProt research tools",
          itemListElement: CALCULATORS.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, url: `${SITE_URL}/tools/${publicSlugFor(c.slug)}` })),
        }}
      />
      {visitor ? (
        <>
          <ToolDirectory items={DIRECTORY} hero={HERO} />
          <Container className="pb-16">
            <p className="type-caption mt-6">
              Calculators run in your browser using fixed formulas. <a href="/terms#ai-toolkit" className="underline">How AI helps here</a>
            </p>
          </Container>
        </>
      ) : (
        <>
          <Container className="pb-3 pt-8 sm:pt-10">
            <h1 className="type-page">Research Toolkit</h1>
            <p className="type-lead mt-1.5 max-w-2xl">Practical tools for research design, statistics, and evidence analysis.</p>
          </Container>
          <Container className="pb-16 pt-3">
            <ToolDirectory items={DIRECTORY} />
            <p className="type-caption mt-12">
              Calculators run in your browser using fixed formulas. <a href="/terms#ai-toolkit" className="underline">How AI helps here</a>
            </p>
          </Container>
        </>
      )}
    </PageShell>
    </SignedInFrame>
  );
}
