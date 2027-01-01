import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOURCE_NOTES } from "@/components/marketing/features/ai-assistant";
import { numbersMissing } from "@/lib/evidence/fill";
import { PUBLIC_QUESTION_CHARS, QUESTION_CREDITS } from "@/lib/assistant/free-question";
import { DEFAULT_LIMITS } from "@/lib/assistant/limits";
import { routeRequest } from "@/lib/assistant/router";
import { getTask, PROJECT_TASKS } from "@/lib/assistant/tasks";
import { TOOL_SPECS } from "@/lib/assistant/tools";
import { demoAnswer, demoProtocolReview, demoProtocolText, demoRedaction, demoReview, LIT_STEPS, PAPERS, TASK_COUNT, TASK_GROUPS, WRONG } from "../demo/assistant";
import { getFeaturePage } from "../pages";

// The assistant's page promises only what the assistant does. Its limits, tasks and sources are compared here with the assistant's own code.

const page = getFeaturePage("ai-assistant")!;
const answer = (q: RegExp) => page.faqs.find((f) => q.test(f.q))!.a;
const read = (...file: string[]) => readFileSync(join(process.cwd(), ...file), "utf8");
const view = read("src/components/assistant/assistant-view.tsx"), card = read("src/components/assistant/answer-card.tsx");
const migrations = join("..", "supabase", "migrations");

describe("the example answers on the assistant's page", () => {
  it("quote real papers, and keep only the statements that pass the app's checks", () => {
    const a = demoAnswer();
    expect(a.blocks).toHaveLength(2);
    expect(a.droppedBlocks).toBe(1);
    expect(JSON.stringify(a)).not.toContain(WRONG);
    for (const b of a.blocks) {
      const [s] = b.sources, paper = PAPERS.find((p) => p.id === s.id)!;
      expect(s.status).toBe("verified");
      expect(paper.abstract).toContain(s.quote);
    }
    // The figure the drawing marks is the one the check reports.
    expect(demoReview()).toContain("33 not found in the sources it quotes");
    expect(numbersMissing(WRONG, PAPERS[0].abstract)).toEqual(["33"]);
    expect(PAPERS.map((p) => p.record.pmid)).toEqual(["35113922", "12789105"]);
  });

  it("show the three ways a point is marked, in the words of the answer card", () => {
    expect(demoProtocolReview().blocks.map((b) => b.sources[0]?.status)).toEqual(["verified", "cited", undefined]);
    expect(demoProtocolText()).toContain(demoProtocolReview().blocks[0].sources[0].quote);
    for (const words of Object.values(SOURCE_NOTES)) expect(card).toContain(words);
    expect(card).toContain("that could not be confirmed in the papers.");
  });

  it("take out the citation that is in no reference list, and keep the other", () => {
    const { text, removed } = demoRedaction();
    expect(removed).toEqual(["Unsaved et al., 2019"]);
    expect(text).toContain("(Placeholder et al., 2023)");
    expect(text).toContain("[citation not in your library]");
  });

  it("name the steps the app names", () => {
    expect(LIT_STEPS).toEqual(["Searching the literature databases", "Thinking about what it read", "Writing the answer", "Checking the answer against the sources"]);
  });
});

describe("what the assistant's page says matches the app", () => {
  const eleven = /\beleven tasks\b/i;

  it("counts and names the tasks the app offers, each once", () => {
    expect(TASK_COUNT).toBe(11);
    expect(TASK_GROUPS.flatMap((g) => g.tasks.map((t) => t.id)).sort()).toEqual(PROJECT_TASKS.map((t) => t.id).sort());
    for (const text of [page.does.find((d) => d.id === "tasks")!.title, answer(/free\?$/), page.plans.free[0], read("src/app/features/page.tsx")]) expect(text).toMatch(eleven);
    const named: Record<string, RegExp> = {
      ask_papers: /ask your papers/, brainstorm: /Brainstorm/, refine_question: /refine a research question/, protocol_review: /review your protocol/, methodology_critique: /critique methodology/,
      evidence_extraction: /extract evidence/, writing_help: /academic writing help/, manuscript_edit: /edit your manuscript/, analysis_plan: /plan data analysis/, document_review: /review a document/, questionnaire_review: /review questionnaire wording/,
    };
    expect(Object.keys(named).sort()).toEqual(PROJECT_TASKS.map((t) => t.id).sort());
    for (const re of Object.values(named)) expect(answer(/Which tasks/)).toMatch(re);
  });

  it("has only tools that read, so it cannot change a project, and none for datasets or questionnaires", () => {
    expect(Object.keys(TOOL_SPECS).sort()).toEqual(["get_manuscript", "get_protocol", "get_reference", "list_pdfs", "list_references", "search_literature", "search_pdfs"]);
    expect(answer(/change my project/)).toMatch(/current protocol, your saved references with their abstracts, PDFs with searchable text and the manuscript you choose\. It does not read your datasets/);
    expect(getTask("questionnaire_review")!.tools).toEqual(["get_protocol"]);
    expect(card).toContain("saveWorksToStudy");
  });

  it("Ask the literature: the databases it names, abstracts only, with or without a project", () => {
    const task = getTask("ask_literature")!;
    for (const d of ["PubMed", "Europe PMC", "OpenAlex"]) for (const text of [task.description, answer(/^What is Ask/), page.does[0].text]) expect(text).toContain(d);
    expect(read("src/lib/assistant/data.ts")).toContain('["pubmed", "europepmc", "openalex"]');
    expect(task).toMatchObject({ needsStudy: false, strict: true, feature: "assistant_literature" });
    expect(answer(/trust/)).toMatch(/reads abstracts, not full papers/);
    // "In an answer from papers": the tasks whose statements need a quote.
    expect(["ask_literature", ...PROJECT_TASKS.map((t) => t.id)].filter((id) => getTask(id)!.strict)).toEqual(["ask_literature", "ask_papers"]);
  });

  it("states the app's own limits", () => {
    const text = answer(/limit/);
    expect(text).toContain(`${DEFAULT_LIMITS.dailyRequestsPerUser} requests a day`);
    expect(text).toContain(`${DEFAULT_LIMITS.maxMessageChars.toLocaleString("en-GB")} characters and ${DEFAULT_LIMITS.maxDocuments} PDFs`);
    const box = view.match(/id="as-question"[^>]*maxLength=\{(\d+)\}/)![1];
    expect(text).toContain(`up to ${Number(box).toLocaleString("en-GB")} characters`);
    expect(answer(/free\?$/)).toContain(`usually takes ${QUESTION_CREDITS.from} to ${QUESTION_CREDITS.to} credits`);
    expect(answer(/free\?$/)).toContain(`while you still have ${QUESTION_CREDITS.to} left`);
    expect(PUBLIC_QUESTION_CHARS).toBeLessThanOrEqual(Number(box));
  });

  it("puts each part under the plan that has it", () => {
    // The first plans: tasks on every plan, Deep mode on paid ones. Ask the literature was added for paid plans only.
    const plans = read(migrations, "20261115090000_billing_plans_payments.sql"), rows = plans.match(/array\['protocol_review'[^\]]*\]/g)!;
    expect(rows[0]).toBe("array['protocol_review', 'assistant_light', 'assistant_standard']");
    expect(rows[1]).toContain("'assistant_deep'");
    expect(read(migrations, "20270330090000_assistant_literature.sql")).toMatch(/array_append\(ai_features, 'assistant_literature'\)\s+where is_paid/);
    expect(page.plans.paid.slice(0, 2)).toEqual(["More questions to the literature", "Deep mode, with a stronger model"]);
    expect(answer(/free\?$/)).toMatch(/More questions and Deep mode need a paid plan/);
    // One question on the Free plan, from the credits it already has.
    expect(read(migrations, "20270401090000_free_literature_question.sql")).toMatch(/p_feature = 'assistant_literature' and public\.assistant_literature_access\(p_user\) = 'free'/);
    expect(page.plans.free).toContain("One question to the literature");
    expect(answer(/free\?$/)).toMatch(/also ask the literature one question, paid from those credits/);
    const asked = { task: "protocol_review" as const, messageChars: 400, contextChars: 6000, documentCount: 1, thorough: true };
    expect(routeRequest({ ...asked, deepAllowed: false }, true, true, false)).toMatchObject({ tier: "standard", downgraded: true });
    expect(routeRequest({ ...asked, deepAllowed: true }, true, true, false).tier).toBe("deep");
  });

  it("is linked from the pages that mention it", () => {
    for (const f of ["src/app/how-it-works/page.tsx", "src/lib/tools/registry.ts", "src/lib/features/literature.ts"]) {
      expect(read(f), f).toContain('"/features/ai-assistant"');
      expect(read(f), f).not.toContain("/features#ai-assistant");
    }
  });
});
