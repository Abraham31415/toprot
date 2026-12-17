import type { Metadata } from "next";
import { Info } from "lucide-react";
import { Container, JsonLd, PageShell } from "@/components/marketing/ui";
import { ToolDirectory } from "@/components/tools/tool-directory";
import { CALCULATORS } from "@/lib/tools/registry";
import { DIRECTORY } from "@/lib/tools/directory";
import { publicSlugFor } from "@/lib/tools/aliases";
import { SignedInFrame } from "@/components/app/signed-in-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Free Research Calculators: Sample Size, Statistics, Epi",
  description:
    "Free research calculators for sample size, power, statistical tests, epidemiology and diagnostic accuracy, each with formula, steps and references.",
  alternates: { canonical: "/tools" },
};

export default function ToolsPage() {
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
      <Container className="pb-3 pt-8 sm:pt-10">
        <h1 className="type-page">Research Toolkit</h1>
        <p className="type-lead mt-1.5 max-w-2xl">Practical tools for research design, statistics, and evidence analysis.</p>
        <p className="type-support mt-3 inline-flex max-w-full items-start gap-2 rounded-control bg-surface-soft px-3 py-2">
          <Info className="mt-0.5 h-4 w-4 flex-none text-primary" aria-hidden="true" />
          <span>Research calculators are free and need no account. Tools marked with a lock work inside a study and need a free account.</span>
        </p>
      </Container>
      <Container className="pb-16 pt-3">
        <ToolDirectory items={DIRECTORY} />
        <p className="type-caption mt-12">
          Calculators run in your browser using fixed formulas. They do not use AI and do not send your inputs anywhere.
        </p>
      </Container>
    </PageShell>
    </SignedInFrame>
  );
}
