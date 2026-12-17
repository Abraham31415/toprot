import type { Metadata } from "next";
import Link from "next/link";
import { Container, JsonLd, PageHeading, PageShell } from "@/components/marketing/ui";
import { CitationEditor } from "@/components/citations/citation-editor";
import { SignedInFrame } from "@/components/app/signed-in-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Citation Formatter: APA, Vancouver, Harvard and More",
  description:
    "Format citations and bibliographies in APA, Vancouver, Harvard, IEEE, Chicago, MLA and other CSL styles. Import RIS, BibTeX or EndNote XML. Free, no AI.",
  alternates: { canonical: "/citations" },
};

export default function CitationsPage() {
  return (
    <SignedInFrame>
    <PageShell>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "ToProt Citation Formatter",
          url: `${SITE_URL}/citations`,
          applicationCategory: "EducationalApplication",
          operatingSystem: "Web",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      <PageHeading eyebrow="Academic writing" title="Citation Formatter" lead="Write [@key] where a citation belongs, pick a style, and get formatted in-text citations and a bibliography. Change the style and everything updates." />
      <Container className="pb-16">
        <CitationEditor />
        <p className="mt-10 max-w-3xl text-xs leading-5 text-navy/60">
          Check the result against your journal&apos;s or institution&apos;s instructions. Style credits are on the <Link href="/about#credits" className="underline">About page</Link>.
        </p>
      </Container>
    </PageShell>
    </SignedInFrame>
  );
}
