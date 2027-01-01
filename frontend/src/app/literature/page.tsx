import type { Metadata } from "next";
import { AboutLiterature } from "@/components/marketing/about-literature";
import { Container, JsonLd, PageHeading, PageShell } from "@/components/marketing/ui";
import { LiteratureExplorer } from "@/components/literature/explorer";
import { SignedInFrame } from "@/components/app/signed-in-frame";
import { LITERATURE } from "@/lib/features/literature";
import { searchFromUrl } from "@/lib/literature/explorer-state";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { getCurrentProfile } from "@/lib/supabase/profile";

const TITLE = "Literature Explorer: Search PubMed, Europe PMC, OpenAlex and more";
const DESCRIPTION =
  "Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref at once or one by one, by keyword, author, journal, DOI or year. Duplicates merged. Export to RIS, BibTeX or EndNote. Free.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/literature" },
  openGraph: { type: "website", siteName: SITE_NAME, title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION, url: "/literature" },
  twitter: { card: "summary_large_image", title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION },
};

// "Save PDF to library" downloads a free copy and extracts its text on the server; give it the PDF library's time.
export const maxDuration = 60;

export default async function LiteraturePage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  // Someone at work in the app gets the search alone (SignedInFrame draws the same line). The large opening, what the search does and where
  // it fits are for visitors.
  const visitor = !(await getCurrentProfile())?.role;
  // An address that already holds a search opens with the results near the top, so the opening does not shrink after the page is drawn.
  const query = Object.entries((await searchParams) ?? {}).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []));
  const searching = searchFromUrl(new URLSearchParams(query).toString()).hasSearch;
  const s2Key = !!process.env.SEMANTIC_SCHOLAR_API_KEY;
  return (
    <SignedInFrame>
    <PageShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "ToProt Literature Explorer",
          url: `${SITE_URL}/literature`,
          description: DESCRIPTION,
          featureList: LITERATURE.does.map((d) => d.title),
          screenshot: `${SITE_URL}${LITERATURE.watch.clip.poster}`,
          applicationCategory: "EducationalApplication",
          operatingSystem: "Web",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      {visitor ? (
        <>
          <LiteratureExplorer s2Key={s2Key} top={LITERATURE.top} searching={searching} />
          <AboutLiterature />
        </>
      ) : (
        <>
          <PageHeading title="Literature Explorer" lead={LITERATURE.top.lead} />
          <Container className="pb-16">
            <LiteratureExplorer s2Key={s2Key} />
          </Container>
        </>
      )}
    </PageShell>
    </SignedInFrame>
  );
}
