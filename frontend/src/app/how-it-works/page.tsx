import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Container, PageHeading, PageShell } from "@/components/marketing/ui";
import { FEATURES } from "@/lib/site";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "A study moves through five stages: research project, full protocol builder, research execution, dissertation builder and manuscript builder. Your study design sets which stages it needs.",
  alternates: { canonical: "/how-it-works" },
};

type Step = { title: string; text: string; features: string[] };

// The five stages of a project (reorganisation plan). Each stage's text names only what is built.
const STEPS: Step[] = [
  {
    title: "Research project",
    text: "Create a project with its title and study design. ToProt shows the stages that design needs. Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref at once, file the papers you keep under the project, and add project documents from your device, Google Drive or OneDrive. Invite your team or a supervisor if you have one; nothing waits on a supervisor.",
    features: ["literature-explorer", "pdf-library", "reference-manager", "teams"],
  },
  {
    title: "Full protocol builder",
    text: "Fill the structured sections once: background, problem and justification, research questions, objectives, a conceptual framework, the literature review chapter and the methods, with a sample size for each objective. Checks flag gaps and contradictions as you go. The protocol document is built in the writing editor, where you edit it in your own words and download it for your ethics committee. When the committee approves it, mark it approved.",
    features: ["protocol-builder", "sample-size", "methodology-validation", "document-generation"],
  },
  {
    title: "Research execution",
    text: "Build questionnaires and publish them as web forms for your team or as public links for respondents, or export them to REDCap and KoBo. Responses become a dataset traced back to your objectives and variables. Clean and analyse it in Data Studio, which also reads Stata and SPSS files, and log milestones and protocol deviations as they happen.",
    features: ["questionnaire-builder", "data-studio", "data-linking", "meta-analysis", "study-tracking"],
  },
  {
    title: "Dissertation builder",
    text: "Start the dissertation, review report or study report from the protocol version your ethics committee approved. Place your results objective by objective with tables and figures linked to Data Studio, which you update when the data change, and list amendments and deviations from the project.",
    features: ["academic-editor", "data-studio"],
  },
  {
    title: "Manuscript builder",
    text: "Choose a journal article template and fill each heading from the matching chapter of your report, then shorten it. Case reports and narrative reviews start here directly. Work through the reporting checklist for your design, cite from your references, and export to Word or save to Google Drive or OneDrive.",
    features: ["academic-editor", "reporting-checklists", "reference-manager"],
  },
];

const featureName = (slug: string) => FEATURES.find((f) => f.slug === slug)?.name;

export default function HowItWorksPage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="How it works"
        title="Enter your study once. Each stage builds on the last."
        lead="ToProt keeps your study in one structured place, so the protocol, the data, the dissertation and the paper stay consistent with each other."
      />
      <Container className="pb-16">
        <p className="mb-10 max-w-3xl text-ink-soft">
          Your study design sets the path. A primary study goes through all five stages. A systematic review writes its protocol and then a review report. A case report or narrative review goes straight to the manuscript. A secondary analysis of existing data skips data collection. No stage is locked.
        </p>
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
          At any step, the <Link href="/features/ai-assistant" className="text-primary underline">AI research assistant</Link> can answer a question from published papers, or help you brainstorm, review your methods and plan an analysis, working from your own project.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/register">Start for free</ButtonLink>
        </div>
      </Container>
    </PageShell>
  );
}
