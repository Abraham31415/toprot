import { newEvidence, onlyConfirmed, reviewStrict, verifyFinalAnswer, type EvidencePaper, type FinalAnswer, type VerifiedAnswer } from "@/lib/assistant/answer";
import { redactUnverifiedCitations, type KnownRef } from "@/lib/assistant/citations";
import { paperFrom, protocolToText } from "@/lib/assistant/data";
import { stepLabel, type ProgressStep } from "@/lib/assistant/progress";
import { getTask, PROJECT_TASKS, TASK_EXAMPLES, type Task, type TaskId } from "@/lib/assistant/tasks";
import type { Work } from "@/lib/literature/types";
import { buildInitialSnapshot } from "@/lib/protocol/quality";
import { once } from "./once";
import { FOUND } from "./search";
import { DEMO_OBJECTIVES, DEMO_PROTOCOL, DEMO_VARIABLES, REF } from "./study";

// What the AI Research Assistant's page draws. The two papers are real, and the words kept here are from their abstracts on PubMed (read
// on 1 January 2027). The answers are examples written for this page, not something the assistant said, so every drawing of one calls it an
// example. What happens to them is the app's own work: its checks decide which statement, source, quote and citation stays.

/** The review of African studies, with the sentences of its abstract that the example uses. */
const AFRICA: Work = {
  ...FOUND[0],
  abstract: "We included data from 24 quality assessed studies, covering 36,395 African children. The overall crude prevalence of myopia over the last two decades is 4.7% (95% CI, 3.9-5.7) in African children.",
};
/** A survey in Kampala, with the sentences of its abstract that the example uses. */
const KAMPALA: Work = {
  id: "pubmed:12789105", source: "pubmed", type: "article-journal", title: "A survey of the prevalence of refractive errors among children in lower primary schools in Kampala district",
  authors: [{ family: "Kawuma", given: "M" }, { family: "Mayeku", given: "R" }], journal: "African health sciences", year: 2002, volume: "2", issue: "2", pages: "69-72", pmid: "12789105",
  abstract: "A total of 623 children aged between 6 and 9 years had a visual acuity testing done at school using the same protocol. Seventy-three children had a significant refractive error of +/-0.50 or worse in one or both eyes, giving a prevalence of 11.6% and the commonest single refractive error was astigmatism, which accounted for 52% of all errors. This was followed by hypermetropia, and myopia was the least common.",
};
/** The second paper has two authors, so the page names both. */
export const PAPERS: EvidencePaper[] = [paperFrom(AFRICA)!, { ...paperFrom(KAMPALA)!, label: "Kawuma and Mayeku (2002)" }];
const [africa, kampala] = PAPERS;

export const QUESTION = "How common is myopia among school children in Africa?";
type Block = FinalAnswer["blocks"][number];
const block = (heading: string | null, text: string, kind: Block["kind"], ...sources: { type: Block["sources"][number]["type"]; id: string; quote?: string }[]): Block =>
  ({ heading, text, kind, sources: sources.map((s) => ({ type: s.type, id: s.id, page: null, quote: s.quote ?? null })) });

const AFRICA_QUOTE = "The overall crude prevalence of myopia over the last two decades is 4.7%";
/** A statement with a figure its paper does not give, to show what the check does with one. */
export const WRONG = "About 33% of African school children have myopia.";

const EXAMPLE: FinalAnswer = {
  summary: "About 4.7% of African school children have myopia, according to a review of 24 studies.",
  blocks: [
    block("Across Africa", "A review of 24 studies, with 36,395 children, puts the prevalence at 4.7% (95% CI 3.9 to 5.7).", "analysis", { type: "paper", id: africa.id, quote: AFRICA_QUOTE }),
    block("In Kampala", "A survey of 623 children aged 6 to 9 found refractive errors in 11.6%. Myopia was the least common type.", "analysis", { type: "paper", id: kampala.id, quote: "myopia was the least common" }),
    block(null, WRONG, "analysis", { type: "paper", id: africa.id, quote: AFRICA_QUOTE }),
  ],
  suggested_searches: ["Which children in Africa are most at risk of myopia?"],
  caveats: [],
};

function readPapers() {
  const ev = newEvidence();
  for (const p of PAPERS) ev.papers.set(p.id, p);
  return ev;
}
const named: KnownRef[] = PAPERS.map((p) => ({ id: p.id, pmid: p.record.pmid, doi: p.record.doi, year: p.year, families: p.families }));

/** The example answer after the checks: two statements with their quotes, and one left out. */
export const demoAnswer = once((): VerifiedAnswer => { const ev = readPapers(); return onlyConfirmed(verifyFinalAnswer(EXAMPLE, ev, named), ev); });
/** What the assistant is told about the statement that fails, before it is left out. */
export const demoReview = once((): string => reviewStrict(EXAMPLE, readPapers(), named) ?? "");

/** The steps the page names while a question to the literature is answered, in order. */
const STEPS: ProgressStep[] = [{ kind: "tool", name: "search_literature" }, { kind: "thinking", pass: 2 }, { kind: "tool", name: "final_answer" }, { kind: "checking" }];
export const LIT_STEPS = STEPS.map((s) => stepLabel(s).replace(/\.\.\.$/, ""));

// --- An answer about the project ----------------------------------------------------------------------------------------------------------

/** The made-up study's protocol, as the assistant reads it. */
export const demoProtocolText = once(() => protocolToText(buildInitialSnapshot(DEMO_PROTOCOL as never, DEMO_OBJECTIVES as never, DEMO_VARIABLES), DEMO_PROTOCOL.front_matter ?? {}));

const SAVED_REFERENCE = { id: "saved-1", title: "Vision testing in classrooms: a sample guide", authors: ["Specimen, D."], year: 2022, abstract: null };

/** An example review of the protocol, with the three ways the page shows where a point comes from. */
export const demoProtocolReview = once((): VerifiedAnswer => {
  const ev = newEvidence();
  ev.protocol = { studyId: REF.general, text: demoProtocolText() };
  ev.refs.set(SAVED_REFERENCE.id, SAVED_REFERENCE);
  return verifyFinalAnswer({
    summary: "", suggested_searches: [], caveats: [],
    blocks: [
      block(null, "What happens when a parent signs but the child says no?", "question", { type: "protocol", id: REF.general, quote: "Parents or guardians sign a consent form, and each child agrees before the examination." }),
      block(null, "Say which guide the examiners follow for the vision test.", "suggestion", { type: "reference", id: SAVED_REFERENCE.id }),
      block(null, "Children in one school tend to be alike, so allow for that in the sample size.", "suggestion"),
    ],
  }, ev, []);
});

// --- A citation that is in nobody's library -----------------------------------------------------------------------------------------------

const DRAFT = "Time outdoors goes with less myopia (Placeholder et al., 2023), and so does a larger classroom (Unsaved et al., 2019).";
const LIBRARY: KnownRef[] = [{ id: "saved-2", year: 2023, families: ["Placeholder", "Example", "Specimen"] }];
export const demoRedaction = once(() => ({ before: DRAFT, ...redactUnverifiedCitations(DRAFT, LIBRARY) }));

// --- The tasks ----------------------------------------------------------------------------------------------------------------------------

/** The tasks for a project, in the order of a study. Each has one of the questions the assistant offers. */
const ORDER: { title: string; ids: TaskId[] }[] = [
  { title: "Shape the idea", ids: ["brainstorm", "refine_question"] },
  { title: "Test the plan", ids: ["protocol_review", "methodology_critique", "questionnaire_review", "analysis_plan"] },
  { title: "Use your papers", ids: ["ask_papers", "evidence_extraction"] },
  { title: "Write it up", ids: ["writing_help", "manuscript_edit", "document_review"] },
];
export const TASK_GROUPS = ORDER.map(({ title, ids }) => ({ title, tasks: ids.map((id): Pick<Task, "id" | "label"> & { ask: string } => ({ id, label: getTask(id)!.label, ask: TASK_EXAMPLES[id][0] })) }));
export const TASK_COUNT = PROJECT_TASKS.length;
