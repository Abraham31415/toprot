import { BarChart3, BrainCircuit, ClipboardList, GraduationCap, ListChecks, Newspaper, type LucideIcon } from "lucide-react";
import { ICONS, type Tone } from "@/components/ds/icons";
import type { ClipSource } from "@/components/marketing/home/clip";
import { CLIPS } from "@/lib/clips";
import type { StageId } from "@/lib/protocol/pathways";
import type { Connections } from "./connections";

// The features that have a public page of their own at /features/<slug>: the four main ones, and the AI assistant that works beside them. The text lives here, as the calculators' text lives in
// lib/tools/seo.ts, and the page, share image, sitemap, links from /features and tests all read it from here.
//
// Every sentence states something the app does today. Where a sentence names a list or a number that the code also holds (statistical
// methods, protocol sections, journals, checklists, chapters), lib/features/__tests__/pages.test.ts compares the two, so changing the
// app without changing this text fails a test.

export type FeaturePoint = { title: string; text: string };

/** Other software or a file format. One with `needs` is named only while that connection is switched on (./connections.ts). */
export type WorksWith = { name: string; text: string; needs?: keyof Connections };

/** A link to a feature's public page, as shown on the other pages. */
export type FeatureLink = { href: string; name: string; line: string; icon: LucideIcon; tone: Tone };

/** Where a feature fits in a project. No feature stands alone, so each page shows what reaches it and what it hands on. */
export type StudyPlace = {
  /** The stage of a project this feature belongs to, or "every" for one that works beside all of them. */
  stage: StageId | "every";
  /** What a feature that works at every stage does at each one. */
  atStage?: Record<StageId, string>;
  /** Its place in the project, in words. */
  fits: string;
  /** What it starts from, and what it passes on. Each line is something the app does today. */
  comesIn: string[];
  goesOn: string[];
  /** Where the things it starts from are, when that is not simply the stage before. */
  comesFrom?: string;
  /** Where it passes things on to, when that is not simply the next stage. */
  goesTo?: string;
  worksWith: WorksWith[];
  /** A line about the order of the stages, when STAGE_PATHS does not suit the feature. */
  paths?: string;
};

/** The address of a feature's page, under /features. */
export type FeatureSlug = "protocol-builder" | "data-studio" | "dissertation-builder" | "manuscript-builder" | "ai-assistant";

export type FeaturePage = StudyPlace & {
  slug: FeatureSlug;
  /** The feature's name, as the app and the homepage use it. */
  name: string;
  /** The section of /features (its entry in FEATURES, lib/site.ts) that links here. */
  section: string;
  icon: LucideIcon;
  tone: Tone;
  /** A recording of the running app, for a feature that has one. */
  clip?: ClipSource;
  /** Search title. The site adds " | ToProt", and both together stay within 60 characters. */
  title: string;
  /** Meta description, at most 160 characters. */
  description: string;
  h1: string;
  lead: string;
  /** What the feature does. Each point is a drawing with one sentence; components/marketing/features draws it by `id`. */
  does: (FeaturePoint & { id: string })[];
  /** What a person does, in the order they do it, under the recording when there is one. */
  steps: FeaturePoint[];
  faqs: { q: string; a: string }[];
  /** Other features to link to, by their key in OTHER_FEATURES. The stages with a page here are already linked from every page. */
  related: string[];
  /** Public calculators and builders to link to, by their address under /tools. */
  calculators: string[];
  /** The strip above the sign-up button: what a free account gives, and what paid plans add. */
  plans: { free: string[]; paid: string[] };
  closing: string;
};

// Said the same way on every page they apply to. "{drives}" becomes the names of the drives that are switched on.
const REFERENCES: WorksWith = { name: "Zotero, EndNote and Mendeley", text: "Import from your Zotero library, or from the RIS, BibTeX or EndNote files the others export." };
export const ZOTERO_SYNC: WorksWith = { needs: "zoteroSync", name: "Zotero sync", text: "Connect the project to a Zotero library to pull changes in and send references back." };
const SAVE_DOCUMENT: WorksWith = { needs: "drives", name: "{drives}", text: "Connect your account to save the document there." };

export const FEATURE_PAGES: FeaturePage[] = [
  {
    slug: "protocol-builder",
    name: "Protocol Builder",
    section: "protocol-builder",
    icon: ClipboardList,
    tone: "violet",
    clip: CLIPS.protocol,
    title: "Research Protocol Builder and Proposal Template",
    description: "Write a research protocol or proposal with guided sections, a sample size for each objective and checks as you type, then download it in Word. Free to start.",
    h1: "Write your research protocol, section by section",
    lead: "Answer guided questions about your study. ToProt checks the answers as you write, then builds the full document for your supervisor and ethics committee.",
    does: [
      { id: "design", title: "Sections that fit your design", text: "A trial, a qualitative study and a systematic review are asked different questions." },
      { id: "checks", title: "Checks while you write", text: "Fixed rules, not AI, point out gaps and contradictions between the sections." },
      { id: "sizes", title: "A sample size for each objective", text: "Ten formulas, from a single proportion to time to event. The largest result sets the size of the study." },
      { id: "references", title: "A background with real references", text: "Search Europe PMC, OpenAlex and Semantic Scholar from inside the section, and cite a paper in one step." },
      { id: "document", title: "The whole document, ready to edit", text: "Change anything, then download it in Word or save it as a PDF." },
      { id: "approval", title: "A record of what was approved", text: "A registered version is locked with its date. Later changes become amendments with a reason." },
    ],
    stage: "protocol",
    fits: "Protocol Builder is the second stage of a ToProt project. What you enter here is used again when you collect the data, analyse it and write up.",
    comesIn: [
      "The study design, which decides the sections you see",
      "Papers saved in the Literature Explorer, ready to cite",
    ],
    goesOn: [
      "Your planned analyses, listed in Data Studio",
      "Questionnaires tied to the protocol version in force",
      "The approved text, for the methods chapter",
    ],
    worksWith: [
      { name: "Word and PDF", text: "Download the protocol as a Word file, or save it as a PDF through your browser's print dialog." },
      { name: "KoBoToolbox and REDCap", text: "Get a KoBo form and a REDCap data dictionary, both built from your variables." },
      { name: "Stata", text: "Get a do-file that loads and labels your dataset, to extend with your own analysis." },
      REFERENCES, ZOTERO_SYNC, SAVE_DOCUMENT,
    ],
    steps: [
      { title: "Start a project", text: "Name the study and choose its design." },
      { title: "Fill in the sections", text: "Each objective gets its own variables, analysis and sample size." },
      { title: "Clear the checks", text: "A side panel lists what is missing or does not match." },
      { title: "Build the document", text: "Front matter, chapters, references and appendices, in one file." },
      { title: "Register it", text: "The version you submit is locked and dated." },
    ],
    faqs: [
      { q: "When would I use Protocol Builder?", a: "When you need a protocol or proposal for your supervisor or ethics committee, and want the objectives, variables, sample size and analysis plan to agree before anyone reviews them. It also suits a systematic review that needs answers for the PROSPERO form." },
      { q: "What does the protocol include?", a: "Study identity, background and scope, objectives, population, design details, variables, statistical plan, sample size, data collection and ethics. The list changes with the design: a qualitative study, for example, has no statistical plan or sample size calculation." },
      { q: "Does AI write the protocol for me?", a: "No. You can write all of it without AI, and the checks are fixed rules. If you want help, AI can suggest wording for a field or ask the questions a reviewer might ask, using AI credits. On paid plans it can also draft the background, using only papers you filed in the project. You decide what to keep." },
      { q: "Can my supervisor review it in ToProt?", a: "Yes. Invite your supervisor to the project. They can comment on each section, ask for changes or approve a version." },
      { q: "What can I download?", a: "The full protocol as a Word file, or as a PDF through your browser's print dialog. You can also generate a data dictionary, a KoBo form, a REDCap form, a Stata file to start the analysis, empty results tables, a methods paragraph, an ethics package and a consent form." },
      { q: "Will my ethics committee accept it?", a: "That decision is the committee's. Check its guide for required headings and forms, and edit the document to match before you submit it." },
      { q: "Is Protocol Builder free?", a: "Yes. A free account includes the sections, the checks, the sample sizes and the Word download, and needs no payment details. Paid plans add AI drafting and raise the limits on projects, storage and AI credits." },
    ],
    related: ["literature", "questionnaire-builder", "ai-assistant"],
    calculators: ["sample-size-calculator", "study-design-assistant", "research-question-builder", "eligibility-criteria-builder", "sampling-strategy-assistant", "statistical-analysis-plan-generator"],
    plans: {
      free: ["All sections and checks", "A sample size for each objective", "Word download"],
      paid: ["AI drafts of the background, from your own papers", "More projects, storage and AI credits"],
    },
    closing: "Start your protocol.",
  },
  {
    slug: "data-studio",
    name: "Data Studio",
    section: "data-studio",
    icon: BarChart3,
    tone: "teal",
    clip: CLIPS.datastudio,
    title: "Online Statistical Analysis Software for Research",
    description: "Import Excel, CSV, Stata or SPSS data, clean it with every step recorded, then run t-tests, chi-square, regression or survival analysis. Free to start.",
    h1: "Clean, analyse and chart your research data",
    lead: "Import a dataset, keep a record of every change, and run the analyses you planned in your protocol.",
    does: [
      { id: "files", title: "Opens the files you have", text: "Excel, CSV, JSON, Stata and SPSS, with labels kept from Stata and SPSS." },
      { id: "versions", title: "Every change is a new version", text: "Preview a step, save it, and go back to any earlier version." },
      { id: "prepare", title: "Describe the column you need", text: "Say it in your own words. You see the formula and the counts first, and add it if it is right." },
      { id: "planned", title: "Your protocol's analyses, ready to run", text: "Run fills in the method and variables, and links the result to its objective." },
      { id: "methods", title: "40 statistical methods", text: "From Table 1 and chi-square to survival analysis. Which ones you can run depends on your plan." },
      { id: "charts", title: "Charts for your report", text: "Colour-blind safe or greyscale. Paid plans save them as SVG, or as PNG up to 600 dpi." },
      { id: "results", title: "Results you can explain", text: "Every result gives the rows it used, its assumptions and text for your methods section." },
    ],
    stage: "execution",
    fits: "Data Studio is part of the third stage of a ToProt project, Research execution. It starts from the analyses you planned, and its results go into your dissertation.",
    comesIn: [
      "The analyses you planned, each under its objective",
      "Your protocol's variables, to link to your columns",
      "Questionnaire responses, already labelled",
    ],
    goesOn: [
      "Tables and charts, each under the right objective",
      "Updated tables when you run an analysis again",
      "A cleaning report for the methods chapter",
    ],
    worksWith: [
      { name: "Excel, CSV, Stata and SPSS", text: "Import .xlsx, .csv, .dta and .sav files. Every plan exports to CSV, and paid plans to the other formats." },
      { name: "REDCap and KoBoToolbox", text: "Import the CSV or Excel file they export. Columns named as in your ToProt questionnaire or protocol can take its labels in one step. Paid plans also export a dataset to REDCap, as a data dictionary with the data to import." },
      { name: "Python, R and Stata scripts", text: "Paid plans export a Python script that repeats an analysis, and the dataset with an R script or Stata do-file that applies its labels." },
      { needs: "drives", name: "{drives}", text: "Connect your account to open a data file from there, or to save a copy of the dataset." },
    ],
    steps: [
      { title: "Bring in the data", text: "Import a file, or use the responses to your form." },
      { title: "Check it", text: "See types, ranges and missing values, and add your own rules." },
      { title: "Clean it", text: "Preview each change, then save a version." },
      { title: "Run the analyses", text: "Start from your protocol's list or pick a method." },
      { title: "Use the results", text: "Copy tables into Word or into your dissertation." },
    ],
    faqs: [
      { q: "When would I use Data Studio?", a: "When you have collected data for a thesis, an audit or a clinical study and need results for each objective. If you are not sure which test fits, a guide starts from your question and design. It also helps when you have to show how the data was cleaned and analysed." },
      { q: "Which statistical tests are included?", a: "Every plan has descriptive statistics, frequency tables, a normality check, chi-square with Fisher's exact test, t-tests, one-way ANOVA, Mann-Whitney, Wilcoxon, Kruskal-Wallis, correlation and Table 1. Pro adds regression, risk and odds ratios, diagnostic accuracy, ROC curves, reliability, agreement and meta-analysis. Advanced and Teams add Kaplan-Meier, Cox regression, multiple imputation, GEE and mixed models." },
      { q: "Does AI run the statistics?", a: "No. Analyses and charts use fixed statistical methods and never use AI credits. On paid plans, an optional AI analyst can explain a result in words. It receives the computed tables and variable names, not your rows of data, and its numbers are checked against the results." },
      { q: "Can AI help me prepare the data?", a: "Yes, on paid plans. Describe a column or the checks you need, and AI proposes them from your column names, labels, ranges and counts. Your rows are not sent, and the answers used in a category are sent only if you agree. ToProt calculates every value, and nothing is added until you add it. Combining right and left eye columns, choosing the columns yourself and comparing with your protocol use no AI, and work on every plan." },
      { q: "How do I know the results are right?", a: "Most methods are tested automatically against reference values from SciPy, statsmodels, NumPy or R. Each result also lists its assumptions and warnings, so you can judge whether the method suits your data." },
      { q: "Can it replace SPSS or Stata?", a: "For the methods it includes, yes. It does not run your own R, Stata or Python code, and it has no repeated-measures ANOVA, factor analysis or survey weighting. Paid plans export the dataset to SPSS, Stata and R, so you can continue there." },
      { q: "Do I need a protocol in ToProt first?", a: "No. Create a project, import your data and start. With a protocol, your planned analyses are listed and its variables can be linked to your columns." },
      { q: "What can I export?", a: "Tables can be copied into Word on every plan, and result tables, datasets and data dictionaries download as CSV. Paid plans add Excel, Stata and SPSS files, a REDCap data dictionary with the data to import, SVG and PNG charts, and scripts for Python, R and Stata." },
      { q: "Who can see my data?", a: "You and the people you add to the project. ToProt does not sell your data or use it for advertising. If your ethics approval requires it, remove names and other identifiers before you import a file." },
      { q: "Is Data Studio free?", a: "The common tests are free, with limits on rows, datasets and analyses a day. More methods, larger datasets and chart files come with paid plans. The pricing page lists the limits." },
    ],
    related: ["questionnaire-builder", "literature", "ai-assistant"],
    calculators: ["chi-square-calculator", "two-sample-t-test", "odds-ratio-calculator", "descriptive-statistics", "simple-logistic-regression", "diagnostic-accuracy-calculator"],
    plans: {
      free: ["Common tests, such as t-tests and chi-square", "Table 1 for your report", "CSV export"],
      paid: ["Regression, ROC curves and meta-analysis", "New columns from a description, with AI", "Excel, SPSS, Stata and REDCap files", "Charts as SVG or high-resolution PNG"],
    },
    closing: "Bring in your data.",
  },
  {
    slug: "dissertation-builder",
    name: "Dissertation Builder",
    section: "academic-editor",
    icon: GraduationCap,
    tone: "terracotta",
    clip: CLIPS.dissertation,
    title: "Dissertation Builder and Thesis Writing Software",
    description: "Start your thesis or dissertation from your protocol. Chapters are laid out, results fill in by objective and citations keep their style. Export to Word.",
    h1: "Start your dissertation from the protocol you already wrote",
    lead: "ToProt lays out the chapters, fills the methods from your protocol and puts each result under its objective. You write the rest.",
    does: [
      { id: "results", title: "Results under each objective", text: "Link a table or chart to an objective in Data Studio and it appears here. When the analysis changes, a linked table is updated." },
      { id: "methods", title: "Methods from your protocol", text: "Filled from the version your ethics committee approved, and linked to it until you unlink it." },
      { id: "outline", title: "Chapters laid out", text: "Outlines for a dissertation, a thesis, a review and a study report. Headings only, so there is no sample text to remove." },
      { id: "citations", title: "Citations that keep their style", text: "Change the style, and the citations and reference list change with it." },
      { id: "review", title: "Comments and track changes", text: "Accept or reject each suggestion. They go into the Word file as tracked changes." },
      { id: "layout", title: "Your university's layout", text: "Set the font, spacing, binding margin and title page, then export to Word." },
    ],
    stage: "dissertation",
    fits: "Dissertation Builder is the fourth stage of a ToProt project. It brings your protocol and your results together in one document.",
    comesIn: [
      "Tables and charts, each under the objective it answers",
      "Amendments and deviations, as tables to explain",
      "The methods text of the approved protocol",
    ],
    goesOn: [
      "The matching chapters, under your article's headings",
      "Their citations, tables and figures",
    ],
    worksWith: [
      { name: "Word and PDF", text: "Start from a .docx file. Export to Word with suggested edits as tracked changes, or save a PDF through your browser's print dialog." },
      REFERENCES, ZOTERO_SYNC, SAVE_DOCUMENT,
    ],
    steps: [
      { title: "Choose the outline", text: "ToProt suggests one that fits your study design." },
      { title: "Bring in the protocol", text: "Its text fills the methods. Change it to the past tense." },
      { title: "Write and cite", text: "Your work saves by itself, and you can name a version." },
      { title: "Place the results", text: "Linked tables and charts are added for you." },
      { title: "Review and export", text: "Work through the comments, then download the Word file." },
    ],
    faqs: [
      { q: "When would I use Dissertation Builder?", a: "When your protocol is in ToProt and it is time to write up, or when you started in Word and want your results and references connected to the text. It saves the most time while your analysis is still changing, because linked tables are updated for you." },
      { q: "Which chapters does the outline have?", a: "The dissertation outline has six: introduction, literature review, research methodology, findings, discussion of findings, and conclusions, implications and recommendations. The declaration, abstract, acknowledgements and abbreviations come before them, and the appendices after. You can rename, add or remove any heading." },
      { q: "Does ToProt write my dissertation?", a: "No. It gives you the headings, the methods text from your protocol and the results of your own analyses. The other chapters start empty. On paid plans, AI can draft, rewrite or review a passage when you ask, and a draft stays marked as AI until you accept it." },
      { q: "Do I need a protocol in ToProt first?", a: "No. You can start from the headings alone or from a Word file. With a protocol in the project, the methods headings are filled for you." },
      { q: "Can I bring in a draft from Word?", a: "Yes, as a .docx file. Headings, paragraphs, lists, tables, links and formatting come across. Pictures, text boxes, footnotes and comments do not, and citations from a reference manager arrive as plain text." },
      { q: "Does it follow my university's format?", a: "The outlines use a common chapter order, and you set the headings, font, spacing, margins and title page. Check the result against your university's guide before you submit it." },
      { q: "Is Dissertation Builder free?", a: "Yes. The outlines, protocol text, citations, comments and Word export work with a free account. AI help with writing needs a paid plan." },
    ],
    related: ["literature", "citations", "ai-assistant"],
    calculators: ["research-timeline-builder", "variables-and-definitions-builder", "data-dictionary-builder", "descriptive-statistics", "missing-data-summary", "effect-size"],
    plans: {
      free: ["Chapter outlines and text from your protocol", "Citations and comments", "Word download"],
      paid: ["AI that drafts, rewrites or reviews a passage", "More projects, storage and AI credits"],
    },
    closing: "Start your dissertation.",
  },
  {
    slug: "manuscript-builder",
    name: "Manuscript Builder",
    section: "academic-editor",
    icon: Newspaper,
    tone: "cobalt",
    clip: CLIPS.manuscript,
    title: "Manuscript Builder: Dissertation to Journal Article",
    description: "Turn a dissertation or study report into a journal article, with STROBE, CONSORT and PRISMA templates, journal word limits and a check before you submit.",
    h1: "Turn your dissertation into a journal article",
    lead: "Choose the article type, and ToProt copies the matching chapters under its headings. Then cut the text to your journal's limits.",
    does: [
      { id: "report", title: "An article from your report", text: "Each heading takes the matching chapter, with its citations, tables and figures. The report itself is not changed." },
      { id: "journal", title: "Your journal's limits", text: "Choose a journal, and ToProt sets its citation style and compares your text with its limits." },
      { id: "templates", title: "Templates for your study type", text: "Observational (STROBE), trial (CONSORT), diagnostic (STARD), qualitative (SRQR), review (PRISMA) and case report (CARE)." },
      { id: "checklist", title: "Reporting checklists", text: "Work through STROBE, CONSORT, PRISMA, STARD or CARE item by item." },
      { id: "ready", title: "Checks before you submit", text: "One list for the journal's limits, citation problems and your checklist. It uses no AI." },
      { id: "files", title: "Files for submission", text: "The article in Word, or one ZIP file with your references, protocol documents and analysis tables." },
    ],
    stage: "manuscript",
    fits: "Manuscript Builder is the last stage of a ToProt project. It starts from the report you have already written.",
    comesIn: [
      "The matching chapters of your dissertation or report",
      "Their citations, tables and figures",
      "Without a dissertation, your protocol or a Word file",
    ],
    goesOn: [
      "The article in Word, for the journal's website",
      "One ZIP file with everything behind it",
    ],
    worksWith: [
      { name: "Word", text: "Start from a .docx file, and download the article with its citations and reference list in the journal's style." },
      REFERENCES, ZOTERO_SYNC, SAVE_DOCUMENT,
    ],
    steps: [
      { title: "Choose the article type", text: "ToProt suggests a template from your study design." },
      { title: "Start from your report", text: "See the words in each part and what was left out." },
      { title: "Choose the journal", text: "The citation style and page layout change to fit." },
      { title: "Cut and revise", text: "Track changes show who suggested what." },
      { title: "Check and download", text: "The \"Ready to submit?\" list shows what is left." },
    ],
    faqs: [
      { q: "When would I use Manuscript Builder?", a: "When your dissertation or study report is finished and you want to publish from it, or when you have results and want to write the article directly. It also helps when you send the paper to a different journal, with other limits and another citation style." },
      { q: "Will it shorten my dissertation for me?", a: "It copies the matching chapters and counts the words in each part. The cutting is yours. On paid plans, you can select a passage and ask AI for a shorter version, then accept or reject it." },
      { q: "Which journals are included?", a: "The Lancet, The New England Journal of Medicine, JAMA, The BMJ, BMJ Open, PLOS ONE, BMC Public Health, Bulletin of the World Health Organization, The Pan African Medical Journal and Scientific Reports, among others. For any other journal, type in its limits. Journals change their rules, so each one links to its own instructions." },
      { q: "Can I write an article without a dissertation in ToProt?", a: "Yes. Start from a template with text from your protocol, from the headings alone, or from a Word file." },
      { q: "Which reporting checklists are included?", a: "STROBE for observational studies, CONSORT for trials, PRISMA for systematic reviews, PRISMA-ScR for scoping reviews, PRISMA-P for review protocols, STARD for diagnostic accuracy studies and CARE for case reports." },
      { q: "Does ToProt submit the article?", a: "No. You download the files and submit them on the journal's website." },
      { q: "Is Manuscript Builder free?", a: "Yes. The templates, journal limits, checklists, citations and Word export work with a free account. AI help, such as rewriting a passage or checking it against a reporting guideline, needs a paid plan." },
    ],
    related: ["literature", "citations", "ai-assistant"],
    calculators: ["effect-size", "confidence-interval-mean", "confidence-interval-proportion", "odds-ratio-calculator", "relative-risk-calculator", "statistical-power-calculator"],
    plans: {
      free: ["Templates and journal limits", "Reporting checklists and citations", "Word download"],
      paid: ["AI that shortens or rewrites a passage", "AI checks against a reporting guideline"],
    },
    closing: "Start your article.",
  },
  {
    slug: "ai-assistant",
    name: "AI Research Assistant",
    section: "ai-assistant",
    icon: BrainCircuit,
    tone: "cobalt",
    title: "AI Research Assistant That Quotes Its Sources",
    description: "Ask a research question and get an answer with quotes from published abstracts, or get help with your own protocol, papers and writing. Free to start.",
    h1: "An AI research assistant that shows its sources",
    lead: "Ask a question and see the papers behind the answer. Or ask about your own protocol, references, PDFs and manuscript.",
    does: [
      { id: "literature", title: "Ask the literature", text: "It searches PubMed, Europe PMC and OpenAlex, reads the abstracts and answers. Save the papers it cites in one step." },
      { id: "checks", title: "Every statement is checked", text: "In an answer from papers, a statement stays only if its quote and its figures are found in them." },
      { id: "tasks", title: "Eleven tasks for your own work", text: "From a first idea to the finished article. Pick a task and a project, then ask in your own words." },
      { id: "sources", title: "See where each point comes from", text: "A quote from your document, a source without a quote, or the AI's own reasoning. Each is marked." },
      { id: "citations", title: "No stray citations", text: "A citation that matches none of your references, or the papers it just found, is taken out of the text." },
      { id: "project", title: "It reads your project and cannot change it", text: "You copy the suggestions you like, and save the papers you want to keep." },
    ],
    stage: "every",
    atStage: {
      project: "Brainstorm ideas and sharpen the question.",
      protocol: "Find papers, and see what a reviewer might ask.",
      execution: "Check the questionnaire's wording and plan the analysis.",
      dissertation: "Get feedback on the argument of a chapter.",
      manuscript: "Tighten a passage, or compare the article with the protocol.",
    },
    fits: "AI Research Assistant works beside every stage of a ToProt project. The more the project holds, the more it can read.",
    comesFrom: "Your project",
    comesIn: [
      "The protocol, with its objectives and variables",
      "Saved references and their abstracts",
      "PDFs with searchable text",
      "The manuscript you choose",
    ],
    goesTo: "You",
    goesOn: [
      "Suggestions, questions and rewrites to copy",
      "Cited papers to save to your references",
      "Rows for the evidence table, if you want them",
    ],
    worksWith: [
      { name: "PubMed, Europe PMC and OpenAlex", text: "Ask the literature searches all three, and links each paper it cites." },
      REFERENCES, ZOTERO_SYNC,
      { name: "Word and PDF", text: "Bring in a draft as a .docx file or upload a paper as a PDF, then ask about it." },
      { needs: "drives", name: "{drives}", text: "Connect your account to add PDFs and Word files from there." },
    ],
    paths: "You can brainstorm, sharpen a question or ask the literature before you have a project.",
    steps: [
      { title: "Ask or pick a task", text: "Type a question for the literature, or choose a task for your project." },
      { title: "Choose what it reads", text: "A project and, for some tasks, PDFs or a manuscript." },
      { title: "Choose the mode", text: "Tasks run in Standard. On paid plans, Deep reads and checks more." },
      { title: "Check the sources", text: "Open the paper, PDF page or document behind a point." },
      { title: "Use what helps", text: "Copy the text, save the papers or ask a follow-up." },
    ],
    faqs: [
      { q: "When would I use the AI Research Assistant?", a: "When you want a first answer from the literature, a second pair of eyes on your protocol before your supervisor reads it, or help with a passage that is not clear yet. It suits questions about your own project, because it can read what is in it." },
      { q: "What is Ask the literature?", a: "A question box at the top of the assistant. It searches PubMed, Europe PMC and OpenAlex, reads the titles and abstracts it finds and answers with quotes. If you choose a project, it can also read the references and PDFs you saved there. It works without a project too." },
      { q: "Which tasks can it do?", a: "Brainstorm, refine a research question, review your protocol, critique methodology, review questionnaire wording, plan data analysis, ask your papers, extract evidence, give academic writing help, edit your manuscript and review a document against your protocol and sources." },
      { q: "What can it read, and can it change my project?", a: "It reads the current protocol, your saved references with their abstracts, PDFs with searchable text and the manuscript you choose. It does not read your datasets, and to have a questionnaire reviewed you paste the questions. It can only open what your own account can open, and it has no way to write to a project. You copy a suggestion or press Save yourself." },
      { q: "Can it invent a reference?", a: "A paper is listed as a source only if the assistant read it for that answer. DOIs, PubMed IDs and author-year citations in the text are compared with your saved references and the papers it just found. Any that match neither are removed, and the answer tells you. A quotation is shown only when its words are found in the source." },
      { q: "How far can I trust an answer?", a: "Use it as a starting point. Ask the literature reads abstracts, not full papers, and only the first papers of each search, so it does not replace a systematic search. A quote can be exact and still be misread, so open the paper before you cite it. The assistant does not approve or score a study, and it does not replace your supervisor or ethics committee." },
      { q: "What is sent to the AI service?", a: "Your question and the parts of your protocol, references, manuscript or PDFs that the request uses are sent to Anthropic, which provides the AI. Ask the literature also sends search words taken from your question to the three databases. The privacy policy lists every service ToProt uses." },
      { q: "Is there a limit on how much I can ask?", a: "You can make 40 requests a day, as long as you have AI credits. A task takes up to 4,000 characters and 8 PDFs you select, and a question to the literature up to 1,000 characters. For a long manuscript, name the section you want it to read. If a request reaches its limit before it is finished, the answer says so." },
      { q: "Is the AI Research Assistant free?", a: "The eleven tasks are on every plan, and a free account starts with AI credits, given once. It can also ask the literature one question, paid from those credits, so ask it while you still have 120 left. More questions and Deep mode need a paid plan, which also brings new credits every month. Each request is charged for what it uses, and a question to the literature usually takes 40 to 120 credits. The pricing page lists the credits of each plan." },
    ],
    related: ["literature", "questionnaire-builder", "citations"],
    calculators: ["research-question-builder", "study-design-assistant", "eligibility-criteria-builder", "variables-and-definitions-builder", "statistical-analysis-plan-generator"],
    plans: {
      free: ["All eleven tasks for your own work", "One question to the literature", "Credits to start with, given once"],
      paid: ["More questions to the literature", "Deep mode, with a stronger model", "New AI credits every month"],
    },
    closing: "Ask your first question.",
  },
];

export const featureHref = (slug: string) => `/features/${slug}`;
export const getFeaturePage = (slug: string): FeaturePage | undefined => FEATURE_PAGES.find((p) => p.slug === slug);
/** The pages that a section of /features links to. Dissertation Builder and Manuscript Builder share one section. */
export const featurePagesFor = (section: string): FeaturePage[] => FEATURE_PAGES.filter((p) => p.section === section);

/** Features whose public page is elsewhere on the site. */
export const OTHER_FEATURES: Record<string, FeatureLink> = {
  "questionnaire-builder": { href: "/tools/questionnaire-builder", name: "Questionnaire Builder", line: "Write the questions and export them to KoBo or REDCap.", icon: ListChecks, tone: "gold" },
  literature: { href: "/literature", name: "Literature Explorer", line: "Search PubMed, Europe PMC, OpenAlex and more at once.", icon: ICONS.literature, tone: "ocean" },
  citations: { href: "/citations", name: "Citation Formatter", line: "Format citations in APA, Vancouver, Harvard and more.", icon: ICONS.references, tone: "ocean" },
  "ai-assistant": { href: "/features/ai-assistant", name: "AI Research Assistant", line: "Ask the literature, or get help with your own project.", icon: BrainCircuit, tone: "cobalt" },
};

/** The other features a page links to, in order. */
export const relatedFeatures = (p: FeaturePage): FeatureLink[] => p.related.flatMap((key) => OTHER_FEATURES[key] ?? []);

/** The software and formats to name on a page, given which connections are switched on. */
export function worksWithNow(p: Pick<StudyPlace, "worksWith">, on: Connections): { name: string; text: string }[] {
  return p.worksWith.flatMap(({ needs, name, text }) => {
    if (needs === "zoteroSync" && !on.zoteroSync) return [];
    if (needs === "drives" && !on.drives.length) return [];
    return [{ name: name.replace("{drives}", on.drives.join(" and ")), text }];
  });
}
