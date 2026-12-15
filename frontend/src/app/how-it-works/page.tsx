import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Container, PageHeading, PageShell } from "@/components/marketing/ui";
import { FEATURES } from "@/lib/site";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "From the first literature search to the publication package: start a project, review the literature, build the protocol, check it, generate documents, run the study and write it up.",
  alternates: { canonical: "/how-it-works" },
};

type Step = { title: string; text: string; features: string[] };

const STEPS: Step[] = [
  {
    title: "Start a project",
    text: "Register and create a study with its title, design and research question. Add background in Project context, and invite a supervisor or your team when you are ready.",
    features: ["teams"],
  },
  {
    title: "Find and review the literature",
    text: "Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref at once, with duplicates merged, and follow citations forwards and backwards. Save papers to the project's references, log each search and screen the records for a review, keep notes in an evidence table, and read, annotate and question your PDFs.",
    features: ["literature-explorer", "reference-manager", "pdf-library"],
  },
  {
    title: "Build your protocol",
    text: "Work through guided sections: objectives, population and eligibility, variables, sample size, statistical methods, data collection and ethics. Save sample size results straight into the protocol, and design questionnaires with skip logic.",
    features: ["protocol-builder", "sample-size", "questionnaire-builder"],
  },
  {
    title: "Check it and get it reviewed",
    text: "Rule-based checks flag inconsistencies, such as a variable whose type does not suit the planned analysis, and the consistency report compares the protocol with your data, manuscripts and checklist. Ask for AI reviewer questions if you want them, then submit the protocol to your supervisor, who comments by section and approves or requests changes.",
    features: ["methodology-validation", "supervisor-review"],
  },
  {
    title: "Generate research documents",
    text: "Create a data dictionary, KoBo and REDCap forms, a Stata skeleton, statistical table shells, a methods paragraph, an ethics package and a consent form from the protocol you entered.",
    features: ["document-generation"],
  },
  {
    title: "Run the study and analyse the data",
    text: "Track milestones and log protocol deviations as they happen. Upload your dataset to Data Studio, clean it, link its columns to the protocol's variables, and run descriptive statistics, tests, regression, survival analysis or a meta-analysis.",
    features: ["study-tracking", "data-studio", "data-linking", "meta-analysis"],
  },
  {
    title: "Write it up and hand it over",
    text: "Write the manuscript with citations from your references, work through the reporting checklist for your design, produce the final deviation report, and download everything as one publication package.",
    features: ["academic-editor", "reporting-checklists"],
  },
];

const featureName = (slug: string) => FEATURES.find((f) => f.slug === slug)?.name;

export default function HowItWorksPage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="How it works"
        title="Enter your study once. Generate what follows from it."
        lead="From the first literature search to the publication package, ToProt keeps your study in one structured place, so everything that depends on it stays consistent."
      />
      <Container className="pb-16">
        <ol className="max-w-3xl space-y-10">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                {i + 1}
              </span>
              <div>
                <h2 className="text-lg font-semibold">{s.title}</h2>
                <p className="mt-1 text-ink-soft">{s.text}</p>
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Features used in this step">
                  {s.features.map((slug) => {
                    const name = featureName(slug);
                    return name ? (
                      <li key={slug}>
                        <Link href={`/features#${slug}`} className="inline-flex rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-soft hover:border-primary hover:text-primary">
                          {name}
                        </Link>
                      </li>
                    ) : null;
                  })}
                </ul>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-10 max-w-3xl text-ink-soft">
          At any step, the <Link href="/features#ai-assistant" className="text-primary underline">AI research assistant</Link> can help you brainstorm, review your methods, summarise literature or plan an analysis, working from your own project.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/register">Start for free</ButtonLink>
          <ButtonLink href="/examples" variant="secondary">
            See a sample study
          </ButtonLink>
        </div>
      </Container>
    </PageShell>
  );
}
