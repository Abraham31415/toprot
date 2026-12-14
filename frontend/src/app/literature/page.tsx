import type { Metadata } from "next";
import { Container, JsonLd, PageHeading, PageShell } from "@/components/marketing/ui";
import { LiteratureExplorer } from "@/components/literature/explorer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Literature Explorer: Search PubMed, Europe PMC, OpenAlex and more",
  description:
    "Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref at once or one by one, by keyword, author, journal, DOI or year. Duplicates merged. Export to RIS, BibTeX or EndNote. Free.",
  alternates: { canonical: "/literature" },
};

export default function LiteraturePage() {
  return (
    <PageShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "ToProt Literature Explorer",
          url: `${SITE_URL}/literature`,
          applicationCategory: "EducationalApplication",
          operatingSystem: "Web",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      <PageHeading eyebrow="Literature" title="Literature Explorer" lead="Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref, one at a time or all at once. Free to search, with no AI and no invented citations." />
      <Container className="pb-16">
        <LiteratureExplorer s2Key={!!process.env.SEMANTIC_SCHOLAR_API_KEY} />
      </Container>
    </PageShell>
  );
}
