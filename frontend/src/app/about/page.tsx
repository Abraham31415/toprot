import type { Metadata } from "next";
import { PageHeading, PageShell, Prose } from "@/components/marketing/ui";

export const metadata: Metadata = {
  title: "About",
  description: "Why ToProt exists and what it does and does not claim to do.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <PageShell>
      <PageHeading eyebrow="About" title="Built for postgraduate and clinical researchers" />
      <Prose>
        <p>
          Writing a protocol, planning the analysis, building data collection forms and preparing an ethics submission
          usually means re-typing the same study details into several documents. ToProt keeps those details in one
          structured place and generates the documents that follow from them.
        </p>
        <h2>What ToProt is</h2>
        <p>
          A research workspace for planning and writing up a study: a structured protocol builder, consistency checks, sample size
          and statistics calculators, a literature explorer, a reference manager, a PDF library, an academic writing editor and document
          generation, with an AI research assistant, supervisor review and study tracking.
        </p>
        <h2>What ToProt is not</h2>
        <ul>
          <li>It does not approve or grade your protocol. AI features only raise questions for you to consider.</li>
          <li>It has no regulatory certification, clinical validation or institutional endorsement.</li>
          <li>It does not replace your supervisor, statistician or ethics committee.</li>
          <li>AI features, such as the AI research assistant and questions about your PDFs, use limited AI credits and work only while the AI service is switched on.</li>
        </ul>
        <h2 id="credits">Credits</h2>
        <p>
          Citations are formatted with the open-source citeproc-js processor, using styles from the official Citation Style Language
          repository, licensed CC BY-SA 3.0 by their authors. Literature records come from OpenAlex, PubMed (US National Library of
          Medicine) and Crossref. ToProt is not affiliated with or endorsed by these services.
        </p>
        <h2>Where it stands</h2>
        <p>
          Features and prices may change as we learn what researchers need. See the{" "}
          <a href="/features">features page</a> for the current list.
        </p>
      </Prose>
    </PageShell>
  );
}
