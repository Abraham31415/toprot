// What the assistant can be asked to do. Each task fixes which read-only tools the agent may use, its starting tier, and
// task-specific guidance. The assistant never writes to a project: it returns suggestions the user applies themselves.

export type ToolName = "get_protocol" | "list_references" | "get_reference" | "search_pdfs" | "list_pdfs" | "get_manuscript" | "search_literature";
export type Tier = "light" | "standard" | "deep";

export type TaskId =
  | "brainstorm" | "refine_question" | "protocol_review" | "methodology_critique" | "literature_summary" | "evidence_extraction"
  | "writing_help" | "manuscript_edit" | "analysis_plan" | "explain_with_citations" | "document_review" | "questionnaire_review" | "ask_literature" | "ask_papers";

export type Task = {
  id: TaskId;
  label: string;
  description: string;
  tier: Tier;
  tools: ToolName[];
  /** The task needs a study (project) to work from. */
  needsStudy: boolean;
  /** The task is about a manuscript. */
  needsManuscript?: boolean;
  guidance: string;
  placeholder: string;
  /** Its own metered feature, with its own model and limits, in place of the tier's. */
  feature?: string;
  /** Every statement needs a quote found in what was read; one without is left out of the answer. */
  strict?: boolean;
  /** Not offered any more, kept so earlier conversations still show their name. */
  retired?: boolean;
};

export const TASKS: Task[] = [
  {
    id: "ask_literature", label: "Ask the literature", description: "Finds papers in PubMed, Europe PMC and OpenAlex and answers from their abstracts, with quotes.", tier: "standard", needsStudy: false,
    tools: ["search_literature", "list_references", "get_reference", "search_pdfs", "list_pdfs"], feature: "assistant_literature", strict: true,
    guidance: `Answer the question from papers. Search with search_literature first (one to three searches), and use the project's own references and PDFs too when they bear on the question.
- A search is two to six plain key words, with abbreviations written out in full. Use general terms only: never put unpublished results, names of people or details that identify the user's site in a search. If a search finds little, try fewer or different words.
- Every block must rest on at least one source with an exact quote that supports it. A block without a quote that is found in the source is deleted. Take quotes from the title or abstract exactly as given.
- Keep numbers exactly as the source gives them, with their confidence intervals, population and place. Any figure that is not in the block's own sources deletes the block, so write counts of papers in words ("three studies").
- Give one point per block, and say what kind of study it comes from when the abstract says so. Where papers disagree, say so in one block that cites both sides.
- If the papers do not answer the question, return no blocks and say so in the summary. Never answer from general knowledge in this task.
- Put the strongest evidence first: national or population surveys and systematic reviews before single hospitals. Leave out no national estimate you read.
- Always write a summary that answers the question directly in one to three sentences, using only figures that are in the blocks, exactly as written there.`,
    placeholder: "e.g. What is the prevalence of hypertension among adults in Uganda?",
  },
  {
    id: "ask_papers", label: "Ask my papers", description: "Answers a question, or gives an overview, from your saved references and PDFs only.", tier: "standard", needsStudy: true,
    tools: ["list_references", "get_reference", "search_pdfs", "list_pdfs"], strict: true,
    guidance: `Use only what the user's saved references (their abstracts) and uploaded PDFs say. For a question, answer it. For a request to summarise, group what the papers say by theme.
- Every block must rest on at least one source with an exact quote that supports it, taken from an abstract or a PDF passage you read. A block without a quote that is found in the source is deleted, so read an abstract with get_reference before you rely on it.
- Keep numbers exactly as the source gives them. Any figure that is not in the block's own sources deletes the block, so write counts of papers in words ("three studies").
- Say when only an abstract was available, and where the papers disagree, citing both sides.
- If they do not cover the question, return no blocks, say so in the summary and give suggested_searches. Never answer from general knowledge in this task.`,
    placeholder: "e.g. What do my papers say about screening thresholds, and where do they disagree?",
  },
  {
    id: "brainstorm", label: "Brainstorm", description: "Generate research directions and angles.", tier: "light", needsStudy: false,
    tools: ["get_protocol", "list_references"],
    guidance: "Offer a few distinct, specific directions with the reasoning for each. Prefer questions the user could actually study with the design and setting they have. Do not name specific papers unless a tool returned them.",
    placeholder: "e.g. What other outcomes could I study in this population?",
  },
  {
    id: "refine_question", label: "Refine a research question", description: "Sharpen a question using PICO or similar.", tier: "light", needsStudy: false,
    tools: ["get_protocol", "list_references"],
    guidance: "Work on the user's own question. Show a sharper version, name what changed and why, and list what is still ambiguous. Offer 2 to 3 alternative wordings.",
    placeholder: "e.g. Make my research question more specific and answerable.",
  },
  {
    id: "protocol_review", label: "Review my protocol", description: "Questions a supervisor or ethics committee might ask.", tier: "standard", needsStudy: true,
    tools: ["get_protocol", "list_references", "get_reference"],
    guidance: "Read the protocol with get_protocol. Raise specific questions and gaps a reviewer might probe. Never say a protocol is good, approved, acceptable or sound, and never give a score or verdict. Quote the protocol text you are questioning (source type protocol).",
    placeholder: "e.g. What would an ethics committee ask about my sample size and consent process?",
  },
  {
    id: "methodology_critique", label: "Critique methodology", description: "Design, bias, confounding and analysis choices.", tier: "standard", needsStudy: true,
    tools: ["get_protocol", "get_reference", "list_references", "search_pdfs"],
    guidance: "Identify specific threats to validity (selection, information, confounding, power, multiplicity) that follow from what is actually written. Say what the user could change. Do not judge the work as a whole.",
    placeholder: "e.g. What biases could affect my cross-sectional design?",
  },
  {
    id: "literature_summary", label: "Summarise literature", retired: true, description: "Summarise saved references and uploaded PDFs.", tier: "standard", needsStudy: true,
    tools: ["list_references", "get_reference", "search_pdfs", "list_pdfs"],
    guidance: "Summarise only what the user's saved references (their abstracts) and uploaded PDFs say. Say clearly when only an abstract was available. Group by theme and note disagreements between sources. Every statement about a paper needs a source.",
    placeholder: "e.g. Summarise what my references say about screening thresholds.",
  },
  {
    id: "evidence_extraction", label: "Extract evidence", description: "Pull design, sample, outcomes and findings from sources.", tier: "standard", needsStudy: true,
    tools: ["list_references", "get_reference", "search_pdfs", "list_pdfs"],
    guidance: "Extract the requested facts (design, population, sample size, outcomes, findings, limitations) per source, with a source and a verbatim quote for each. If a fact is not stated in what you read, say it is not stated. Never infer or fill gaps.",
    placeholder: "e.g. For each uploaded paper, list design, sample size and main finding.",
  },
  {
    id: "writing_help", label: "Academic writing help", description: "Structure, clarity and argument for a manuscript.", tier: "standard", needsStudy: true, needsManuscript: true,
    tools: ["get_manuscript", "list_references", "get_reference"],
    guidance: "Give feedback on structure, argument and clarity of the user's own text, quoting the passage you mean (source type manuscript). Do not add new factual claims, numbers or citations. You may point to saved references the user could cite, by source.",
    placeholder: "e.g. Is the argument in my introduction clear? Where does it lose focus?",
  },
  {
    id: "manuscript_edit", label: "Edit my manuscript", description: "Suggested rewrites of passages you point to.", tier: "standard", needsStudy: true, needsManuscript: true,
    tools: ["get_manuscript"],
    guidance: "Suggest improved wording for the passages the user asks about. For each, use a rewrite block whose source quotes the ORIGINAL passage from the manuscript. Preserve the meaning exactly. Never add facts, numbers, results or citations that are not in the original.",
    placeholder: "e.g. Tighten the Methods section without changing its meaning.",
  },
  {
    id: "analysis_plan", label: "Plan data analysis", description: "Suggest analyses that fit the design and variables.", tier: "standard", needsStudy: true,
    tools: ["get_protocol", "list_references"],
    guidance: "Base the plan on the variables, design and sample in the protocol. Name the analysis, why it fits, its assumptions, and what to check. Do not run numbers or invent results. Say if the protocol is missing information needed to choose.",
    placeholder: "e.g. Suggest a statistical analysis plan for my primary outcome.",
  },
  {
    id: "explain_with_citations", label: "Explain with sources", retired: true, description: "Answer a question using only your references and PDFs.", tier: "standard", needsStudy: true,
    tools: ["list_references", "get_reference", "search_pdfs", "list_pdfs"],
    guidance: "Answer using only what the user's saved references and uploaded PDFs say. If they do not cover the question, say so and suggest literature searches instead of answering from memory.",
    placeholder: "e.g. According to my references, what is the usual screening schedule?",
  },
  {
    id: "document_review", label: "Review a document", description: "Check a manuscript against your protocol and sources.", tier: "standard", needsStudy: true, needsManuscript: true,
    tools: ["get_manuscript", "get_protocol", "search_pdfs", "list_pdfs"],
    guidance: "Compare the manuscript with the protocol and the uploaded sources. Point out inconsistencies, unsupported claims and missing items, quoting both sides. Do not judge overall quality.",
    placeholder: "e.g. Does my Methods section match my protocol?",
  },
  {
    id: "questionnaire_review", label: "Review questionnaire wording", description: "Wording, answer options and coverage of your questions.", tier: "standard", needsStudy: false,
    tools: ["get_protocol"],
    guidance: "Review the questions the user pastes (for example from the Questionnaire Builder), or the protocol's variables when a project is selected. For each problem, quote the question and say what to change: double-barrelled, leading or loaded wording, vague time frames, overlapping or missing answer options, reading level, and sensitive items asked too early. When a project is selected, say which protocol variables or objectives no question covers. Do not claim a questionnaire is valid or reliable, never give a score, and do not name validated scales unless a tool returned them; suggest that the user searches for one and pilot-tests the questions.",
    placeholder: "e.g. Paste your questions and ask: are any of these leading or double-barrelled?",
  },
];

/** The tasks offered in the project form. Ask the literature has a box of its own. */
export const PROJECT_TASKS = TASKS.filter((t) => !t.retired && t.id !== "ask_literature");

export const TASK_IDS = TASKS.map((t) => t.id) as TaskId[];
export const getTask = (id: string): Task | undefined => TASKS.find((t) => t.id === id);

/** Two or three questions per task that a tap puts in the request box, so a first request is one tap away. */
export const TASK_EXAMPLES: Record<TaskId, string[]> = {
  ask_literature: ["What is the prevalence of hypertension among adults in Uganda?", "Which risk factors for neonatal sepsis have studies in East Africa found?", "Does community health worker follow-up improve tuberculosis treatment completion?"],
  ask_papers: ["What do my papers say about my main outcome?", "Where do my papers disagree?", "What limitations do my papers report?"],
  brainstorm: ["What other outcomes could I study in this population?", "Which gaps in my references could become a study?"],
  refine_question: ["Make my research question more specific and answerable.", "Rewrite my question using PICO."],
  protocol_review: ["What would an ethics committee ask about my sample size and consent?", "Which parts of my methods are unclear?", "Do my objectives match my research questions?"],
  methodology_critique: ["What biases could affect my design?", "How should I handle confounding in my analysis?"],
  literature_summary: ["Summarise what my references say about my main outcome.", "Where do my sources disagree?"],
  evidence_extraction: ["For each uploaded paper, list design, sample size and main finding.", "Which papers report prevalence, and what did they find?"],
  writing_help: ["Is the argument in my introduction clear?", "Where does my discussion lose focus?"],
  manuscript_edit: ["Tighten the Methods section without changing its meaning.", "Make the abstract fit 250 words."],
  analysis_plan: ["Suggest an analysis plan for my primary outcome.", "Which test fits each of my objectives?"],
  explain_with_citations: ["What do my references say about the usual screening schedule?", "Explain the main risk factors, citing my sources."],
  document_review: ["Does my Methods section match my protocol?", "What is missing from my results section?"],
  questionnaire_review: ["Are any of my questions leading or double-barrelled?", "Does my questionnaire cover every variable in my protocol?"],
};
