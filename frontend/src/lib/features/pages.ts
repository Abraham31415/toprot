import {
  BadgeCheck, BarChart3, ChartScatter, ClipboardList, Files, GraduationCap, History, ListChecks, ListTree, MessageSquareText, Newspaper, Ruler, ShieldCheck, Table2,
  Target, type LucideIcon,
} from "lucide-react";
import { ICONS, type Tone } from "@/components/ds/icons";
import type { ClipSource } from "@/components/marketing/home/clip";
import { CLIPS } from "@/lib/clips";
import type { StageId } from "@/lib/protocol/pathways";
import type { Connections } from "./connections";

// The four main features that have a public page of their own at /features/<slug>. The text lives here, as the calculators' text lives in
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
  /** The stage of a project this feature belongs to. */
  stage: StageId;
  /** Its place in the project, in words. */
  fits: string;
  /** What it starts from, and what it passes on. Each line is something the app does today. */
  comesIn: string[];
  goesOn: string[];
  /** Where it passes things on to, when that is not simply the next stage. */
  goesTo?: string;
  worksWith: WorksWith[];
  /** A line about the order of the stages, when STAGE_PATHS does not suit the feature. */
  paths?: string;
};

export type FeaturePage = StudyPlace & {
  slug: string;
  /** The feature's name, as the app and the homepage use it. */
  name: string;
  /** The section of /features (its entry in FEATURES, lib/site.ts) that links here. */
  section: string;
  icon: LucideIcon;
  tone: Tone;
  /** A recording of the running app. */
  clip: ClipSource;
  /** Search title. The site adds " | ToProt", and both together stay within 60 characters. */
  title: string;
  /** Meta description, at most 160 characters. */
  description: string;
  h1: string;
  lead: string;
  does: (FeaturePoint & { icon: LucideIcon })[];
  whenToUse: string[];
  steps: FeaturePoint[];
  faqs: { q: string; a: string }[];
  /** Other features to link to, by their key in OTHER_FEATURES. The stages with a page here are already linked from every page. */
  related: string[];
  /** Public calculators and builders to link to, by their address under /tools. */
  calculators: string[];
  closing: string;
};

// Said the same way on every page they apply to. "{drives}" becomes the names of the drives that are switched on.
const REFERENCES: WorksWith = { name: "Zotero, EndNote and Mendeley", text: "Import from your Zotero library, or from the RIS, BibTeX or EndNote files the others export." };
const ZOTERO_SYNC: WorksWith = { needs: "zoteroSync", name: "Zotero sync", text: "Connect the project to a Zotero library to pull changes in and send references back." };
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
    lead: "Answer guided questions about your study. ToProt points out gaps and contradictions as you write, then builds the full document for your supervisor and ethics committee.",
    does: [
      { icon: ICONS.protocol, title: "Sections that fit your design", text: "Choose a study design from the list or type your own. A trial, a qualitative study and a systematic review are asked different questions, and your answers are kept if you change the design." },
      { icon: ShieldCheck, title: "Checks while you write", text: "Fixed rules, not AI, flag problems such as a missing outcome variable, a sample size method that does not match the planned analysis, or no plan for missing data." },
      { icon: ICONS.sampleSize, title: "A sample size for each objective", text: "Ten formulas, from a single proportion to time to event, each with its working and reference. The largest result sets the size of the study, after non-response and design effect." },
      { icon: ICONS.literature, title: "A background with real references", text: "Search Europe PMC, OpenAlex and Semantic Scholar from inside the section, worldwide or for your country. Save a paper and cite it in the text in one step." },
      { icon: ICONS.documents, title: "The whole document, ready to edit", text: "Title page, abstract, chapters one to three, conceptual framework, references, budget, work plan and appendices. Change anything, then download it in Word or save it as a PDF." },
      { icon: BadgeCheck, title: "A record of what was approved", text: "Registering a version locks it with the date. Later changes become amendments with a reason, and the ethics approval is kept with its date, reference number and letter." },
    ],
    stage: "protocol",
    fits: "Protocol Builder is the second stage of a ToProt project. What you enter here is used again when you collect the data, analyse it and write up.",
    comesIn: [
      "The title and study design you gave the project. The design decides which sections you see.",
      "Papers you saved to the project from the Literature Explorer, ready to cite in the background.",
    ],
    goesOn: [
      "The analyses you planned are listed in Data Studio, under the objective each one answers.",
      "Every questionnaire you save to the project is tied to the protocol version in force.",
      "Later, the approved version fills the methods chapter of your dissertation.",
    ],
    worksWith: [
      { name: "Word and PDF", text: "Download the protocol as a Word file, or save it as a PDF through your browser's print dialog." },
      { name: "KoBoToolbox and REDCap", text: "Get a KoBo form and a REDCap data dictionary, both built from your variables." },
      { name: "Stata", text: "Get a do-file that loads and labels your dataset, to extend with your own analysis." },
      REFERENCES, ZOTERO_SYNC, SAVE_DOCUMENT,
    ],
    whenToUse: [
      "You need a protocol or proposal for your supervisor or ethics committee.",
      "You want your objectives, variables, sample size and analysis plan to agree before anyone reviews them.",
      "You are planning a systematic review and also need answers for the PROSPERO form.",
      "You want the data dictionary, the KoBo or REDCap form and the consent form to come from the same protocol.",
    ],
    steps: [
      { title: "Start a project", text: "Name the study and choose its design. The sections that design needs appear, and you can change the design later." },
      { title: "Fill in the sections", text: "Start with the background and objectives. Each specific objective gets its own research question, variables, planned analysis and sample size." },
      { title: "Clear the checks", text: "A side panel shows the document so far and lists what is missing or does not match." },
      { title: "Build the document", text: "ToProt puts the front matter, chapters, references and appendices together. Edit it in your own words, then download it." },
      { title: "Register the version you submit", text: "It is locked and dated. Record the ethics approval when it comes, and make later changes as amendments." },
    ],
    faqs: [
      { q: "What does the protocol include?", a: "Study identity, background and scope, objectives, population, design details, variables, statistical plan, sample size, data collection and ethics. The list changes with the design: a qualitative study, for example, has no statistical plan or sample size calculation." },
      { q: "Does AI write the protocol for me?", a: "No. You can write all of it without AI, and the checks are fixed rules. If you want help, AI can suggest wording for a field or ask the questions a reviewer might ask, using AI credits. On paid plans it can also draft the background, using only papers you filed in the project. You decide what to keep." },
      { q: "Can my supervisor review it in ToProt?", a: "Yes. Invite your supervisor to the project. They can comment on each section, ask for changes or approve a version." },
      { q: "What can I download?", a: "The full protocol as a Word file, or as a PDF through your browser's print dialog. You can also generate a data dictionary, a KoBo form, a REDCap form, a Stata file to start the analysis, empty results tables, a methods paragraph, an ethics package and a consent form." },
      { q: "Will my ethics committee accept it?", a: "That decision is the committee's. Check its guide for required headings and forms, and edit the document to match before you submit it." },
      { q: "Is Protocol Builder free?", a: "Yes. A free account includes the sections, the checks, the sample sizes and the Word download, and needs no payment details. Paid plans add AI drafting and raise the limits on projects, storage and AI credits." },
    ],
    related: ["literature", "questionnaire-builder"],
    calculators: ["sample-size-calculator", "study-design-assistant", "research-question-builder", "eligibility-criteria-builder", "sampling-strategy-assistant", "statistical-analysis-plan-generator"],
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
    h1: "Clean, analyse and chart your research data in one place",
    lead: "Import a dataset, clean it without losing the original, and run the analyses you planned in your protocol. Each result shows the rows it used, its assumptions and text for your methods section.",
    does: [
      { icon: ICONS.data, title: "Opens the files you have", text: "CSV, Excel (.xlsx), JSON, Stata and SPSS files, with labels and missing-value codes kept from Stata and SPSS. Responses from your ToProt forms arrive already labelled." },
      { icon: History, title: "Cleaning with a record", text: "Recode, group, calculate, tidy text, remove duplicates and fill missing values. Preview each step, save it as a new version, and go back to any earlier one. A cleaning report is written for your methods section." },
      { icon: Target, title: "Your planned analyses, listed", text: "The analyses in your protocol appear under their objectives. Run fills in the method, outcome and exposure, and links the result to its objective." },
      { icon: ICONS.statistics, title: "40 statistical methods", text: "From descriptive tables, t-tests and chi-square to regression, ROC curves, meta-analysis, survival analysis and mixed models. Which ones you can run depends on your plan." },
      { icon: Table2, title: "Results you can explain", text: "Each result gives the rows used and left out, the assumptions, any warnings and text for your methods. It also keeps the settings and the data version, so it can be repeated." },
      { icon: ChartScatter, title: "Charts for your report", text: "Histograms, box plots, grouped bars, scatter plots, means with confidence intervals and more, in colour-blind safe or greyscale palettes. Paid plans save them as SVG, or as PNG up to 600 dpi." },
    ],
    stage: "execution",
    fits: "Data Studio is part of the third stage of a ToProt project, Research execution. It starts from the analyses you planned, and its results go into your dissertation.",
    comesIn: [
      "The analyses you planned in the protocol, listed under the objective each one answers.",
      "Your protocol's variables, which you link to the columns of your dataset.",
      "Responses to your ToProt questionnaires, collected in this same stage, as a dataset with its labels in place.",
    ],
    goesOn: [
      "A table or chart linked to an objective appears in that part of the results chapter.",
      "When you run an analysis again, its linked table in the dissertation is brought up to date.",
      "The cleaning report gives you text for the methods chapter.",
    ],
    worksWith: [
      { name: "Excel, CSV, Stata and SPSS", text: "Import .xlsx, .csv, .dta and .sav files. Every plan exports to CSV, and paid plans to the other formats." },
      { name: "REDCap and KoBoToolbox", text: "Import the CSV or Excel file they export. Columns named as in your ToProt questionnaire or protocol can take its labels in one step. Paid plans also export a dataset to REDCap, as a data dictionary with the data to import." },
      { name: "Python, R and Stata scripts", text: "Paid plans export a Python script that repeats an analysis, and the dataset with an R script or Stata do-file that applies its labels." },
      { needs: "drives", name: "{drives}", text: "Connect your account to open a data file from there, or to save a copy of the dataset." },
    ],
    whenToUse: [
      "You have collected data for a thesis, an audit or a clinical study and need results for each objective.",
      "Your data is in Excel, or exported from KoBoToolbox, REDCap, Stata or SPSS.",
      "You are not sure which test fits and want a guide that starts from your question and design.",
      "You have to show how the data was cleaned and analysed.",
    ],
    steps: [
      { title: "Bring in the data", text: "Start a project, then import a file and check the preview, or turn the responses from your ToProt forms into a dataset." },
      { title: "Check it", text: "See each variable's type, range and missing values. Add rules, such as discharge date on or after admission date, to list the rows that break them." },
      { title: "Clean it", text: "Preview each change, then save a version. Earlier versions stay available." },
      { title: "Run the analyses", text: "Start from your protocol's list, pick a method yourself, or answer the guide's questions to find a test." },
      { title: "Use the results", text: "Copy tables into Word, or let results linked to an objective appear in your ToProt dissertation." },
    ],
    faqs: [
      { q: "Which statistical tests are included?", a: "Every plan has descriptive statistics, frequency tables, a normality check, chi-square with Fisher's exact test, t-tests, one-way ANOVA, Mann-Whitney, Wilcoxon, Kruskal-Wallis, correlation and Table 1. Pro adds regression, risk and odds ratios, diagnostic accuracy, ROC curves, reliability, agreement and meta-analysis. Advanced and Teams add Kaplan-Meier, Cox regression, multiple imputation, GEE and mixed models." },
      { q: "Does AI run the statistics?", a: "No. Analyses and charts use fixed statistical methods and never use AI credits. On paid plans, an optional AI analyst can explain a result in words. It receives the computed tables and variable names, not your rows of data, and its numbers are checked against the results." },
      { q: "How do I know the results are right?", a: "Most methods are tested automatically against reference values from SciPy, statsmodels, NumPy or R. Each result also lists its assumptions and warnings, so you can judge whether the method suits your data." },
      { q: "Can it replace SPSS or Stata?", a: "For the methods it includes, yes. It does not run your own R, Stata or Python code, and it has no repeated-measures ANOVA, factor analysis or survey weighting. Paid plans export the dataset to SPSS, Stata and R, so you can continue there." },
      { q: "Do I need a protocol in ToProt first?", a: "No. Create a project, import your data and start. With a protocol, your planned analyses are listed and its variables can be linked to your columns." },
      { q: "What can I export?", a: "Tables can be copied into Word on every plan, and result tables, datasets and data dictionaries download as CSV. Paid plans add Excel, Stata and SPSS files, a REDCap data dictionary with the data to import, SVG and PNG charts, and scripts for Python, R and Stata." },
      { q: "Who can see my data?", a: "You and the people you add to the project. ToProt does not sell your data or use it for advertising. If your ethics approval requires it, remove names and other identifiers before you import a file." },
      { q: "Is Data Studio free?", a: "The common tests are free, with limits on rows, datasets and analyses a day. More methods, larger datasets and chart files come with paid plans. The pricing page lists the limits." },
    ],
    related: ["questionnaire-builder", "literature"],
    calculators: ["chi-square-calculator", "two-sample-t-test", "odds-ratio-calculator", "descriptive-statistics", "simple-logistic-regression", "diagnostic-accuracy-calculator"],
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
    lead: "ToProt lays out the chapters, fills the methods from your protocol and places each results table under its objective. You write the rest with your references beside you.",
    does: [
      { icon: ListTree, title: "Chapters laid out", text: "Outlines for a dissertation, a thesis, the report of a systematic or scoping review, and a study report, from the first pages to the appendices. Headings only, so there is no sample text to remove." },
      { icon: ICONS.protocol, title: "Methods from your protocol", text: "Design, sampling, data collection, analysis and ethics are filled from the version your ethics committee approved, or from your latest one. The text stays linked to the protocol until you unlink it." },
      { icon: Table2, title: "Results under each objective", text: "Link a table or chart in Data Studio to an objective and it appears in that part of the results chapter. When the analysis changes, a linked table is updated." },
      { icon: ICONS.references, title: "Citations that keep their style", text: "Cite from your project's references in APA, Vancouver, Harvard or another citation style. Change the style, and the citations and reference list change with it." },
      { icon: MessageSquareText, title: "Comments and track changes", text: "Your supervisor can comment on the text. Suggested edits are accepted or rejected one by one, and go into the Word file as tracked changes." },
      { icon: ICONS.documents, title: "Your university's layout", text: "Set the font, line spacing, binding margin and title page, and add a table of contents and lists of tables and figures. Then export to Word." },
    ],
    stage: "dissertation",
    fits: "Dissertation Builder is the fourth stage of a ToProt project. It brings your protocol and your results together in one document.",
    comesIn: [
      "Tables and charts from Data Studio, each under the objective it answers.",
      "Amendments and deviations you recorded during the study, as tables for you to explain.",
      "From the protocol stage, the methods text of the version your ethics committee approved.",
    ],
    goesOn: [
      "The matching chapters are copied under the headings of your article.",
      "Their citations, tables and figures go with them, and the dissertation itself is not changed.",
    ],
    worksWith: [
      { name: "Word and PDF", text: "Start from a .docx file. Export to Word with suggested edits as tracked changes, or save a PDF through your browser's print dialog." },
      REFERENCES, ZOTERO_SYNC, SAVE_DOCUMENT,
    ],
    whenToUse: [
      "Your protocol is in ToProt and it is time to write up.",
      "You started in Word and want your results and references connected to the text.",
      "You are writing the report of a systematic or scoping review, or of a study that used existing records.",
      "Your analysis is still changing and you do not want to retype the tables.",
    ],
    steps: [
      { title: "Choose the outline", text: "Once your project is at the dissertation stage, ToProt suggests the one that fits your study design. You can pick another." },
      { title: "Bring in the protocol", text: "Its text fills the methods headings, unless you turn that off. Change it to the past tense, because a protocol says what you planned to do." },
      { title: "Write and cite", text: "Add text, citations, tables and figures. Your work saves by itself, and you can name a version and return to it." },
      { title: "Place the results", text: "Tables and charts linked to an objective are added when you open the report. The changes you logged during the study can fill the section on amendments." },
      { title: "Review and export", text: "Work through your supervisor's comments, then download the Word file. When you are ready to publish, start the article from the same text." },
    ],
    faqs: [
      { q: "Which chapters does the outline have?", a: "The dissertation outline has six: introduction, literature review, research methodology, findings, discussion of findings, and conclusions, implications and recommendations. The declaration, abstract, acknowledgements and abbreviations come before them, and the appendices after. You can rename, add or remove any heading." },
      { q: "Does ToProt write my dissertation?", a: "No. It gives you the headings, the methods text from your protocol and the results of your own analyses. The other chapters start empty. On paid plans, AI can draft, rewrite or review a passage when you ask, and a draft stays marked as AI until you accept it." },
      { q: "Do I need a protocol in ToProt first?", a: "No. You can start from the headings alone or from a Word file. With a protocol in the project, the methods headings are filled for you." },
      { q: "Can I bring in a draft from Word?", a: "Yes, as a .docx file. Headings, paragraphs, lists, tables, links and formatting come across. Pictures, text boxes, footnotes and comments do not, and citations from a reference manager arrive as plain text." },
      { q: "Does it follow my university's format?", a: "The outlines use a common chapter order, and you set the headings, font, spacing, margins and title page. Check the result against your university's guide before you submit it." },
      { q: "Is Dissertation Builder free?", a: "Yes. The outlines, protocol text, citations, comments and Word export work with a free account. AI help with writing needs a paid plan." },
    ],
    related: ["literature", "citations"],
    calculators: ["research-timeline-builder", "variables-and-definitions-builder", "data-dictionary-builder", "descriptive-statistics", "missing-data-summary", "effect-size"],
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
    lead: "Choose the article type, and ToProt copies the matching chapters under its headings, with their citations, tables and figures. Then cut the text to your journal's limits.",
    does: [
      { icon: GraduationCap, title: "An article from your report", text: "Each main heading takes the matching chapter of your dissertation or report. Tables and figures stay linked to your analysis, and the report itself is not changed." },
      { icon: ListTree, title: "Templates for your study type", text: "Observational (STROBE), trial (CONSORT), diagnostic accuracy (STARD), qualitative (SRQR), systematic review (PRISMA) and case report (CARE), plus original articles, narrative reviews and conference abstracts." },
      { icon: Ruler, title: "Your journal's limits", text: "Choose from journals such as The BMJ, PLOS ONE and BMC Public Health, or type in the limits of another. ToProt sets the citation style and compares your word counts, references, tables and sections with the limits." },
      { icon: ListChecks, title: "Reporting checklists", text: "Work through STROBE, CONSORT, PRISMA, STARD or CARE item by item, and record where each item is reported. Items still missing stay on the list." },
      { icon: ShieldCheck, title: "Checks before you submit", text: "One list brings together the journal's limits, citation problems and your reporting checklist. It uses no AI." },
      { icon: Files, title: "Files for submission", text: "Download the article in Word. The publication package puts it in one ZIP file with your references (RIS and BibTeX), protocol documents and analysis tables." },
    ],
    stage: "manuscript",
    fits: "Manuscript Builder is the last stage of a ToProt project. It starts from the report you have already written.",
    comesIn: [
      "The matching chapters of your dissertation or report, with their citations, tables and figures.",
      "A list of the chapters that were left out, so you can check that nothing you need is missing.",
      "Without a dissertation, the text of your protocol or a Word file.",
    ],
    goesOn: [
      "The article as a Word file, which you submit on the journal's website.",
      "One ZIP file with the article, your references, protocol documents and analysis tables.",
    ],
    worksWith: [
      { name: "Word", text: "Start from a .docx file, and download the article with its citations and reference list in the journal's style." },
      REFERENCES, ZOTERO_SYNC, SAVE_DOCUMENT,
    ],
    whenToUse: [
      "Your dissertation or study report is finished and you want to publish from it.",
      "You have results and want to write the article directly.",
      "The journal asks for a STROBE, CONSORT or PRISMA checklist.",
      "You are sending the paper to a different journal, with other limits and another citation style.",
    ],
    steps: [
      { title: "Choose the article type", text: "ToProt suggests a template from your project's study design." },
      { title: "Start from your report", text: "The matching chapters are copied in. You see how many words each part has and what was left out." },
      { title: "Choose the journal", text: "The citation style and page layout change to fit, and the limits are checked against your text." },
      { title: "Cut and revise", text: "Shorten each section. Comments and track changes show who suggested what." },
      { title: "Check and download", text: "The \"Ready to submit?\" list shows what is left. Then download the Word file and submit it on the journal's website." },
    ],
    faqs: [
      { q: "Will it shorten my dissertation for me?", a: "It copies the matching chapters and counts the words in each part. The cutting is yours. On paid plans, you can select a passage and ask AI for a shorter version, then accept or reject it." },
      { q: "Which journals are included?", a: "The Lancet, The New England Journal of Medicine, JAMA, The BMJ, BMJ Open, PLOS ONE, BMC Public Health, Bulletin of the World Health Organization, The Pan African Medical Journal and Scientific Reports, among others. For any other journal, type in its limits. Journals change their rules, so each one links to its own instructions." },
      { q: "Can I write an article without a dissertation in ToProt?", a: "Yes. Start from a template with text from your protocol, from the headings alone, or from a Word file." },
      { q: "Which reporting checklists are included?", a: "STROBE for observational studies, CONSORT for trials, PRISMA for systematic reviews, PRISMA-ScR for scoping reviews, PRISMA-P for review protocols, STARD for diagnostic accuracy studies and CARE for case reports." },
      { q: "Does ToProt submit the article?", a: "No. You download the files and submit them on the journal's website." },
      { q: "Is Manuscript Builder free?", a: "Yes. The templates, journal limits, checklists, citations and Word export work with a free account. AI help, such as rewriting a passage or checking it against a reporting guideline, needs a paid plan." },
    ],
    related: ["literature", "citations"],
    calculators: ["effect-size", "confidence-interval-mean", "confidence-interval-proportion", "odds-ratio-calculator", "relative-risk-calculator", "statistical-power-calculator"],
    closing: "Start your article.",
  },
];

export const featureHref = (slug: string) => `/features/${slug}`;
export const getFeaturePage = (slug: string): FeaturePage | undefined => FEATURE_PAGES.find((p) => p.slug === slug);
/** The pages that a section of /features links to. Dissertation Builder and Manuscript Builder share one section. */
export const featurePagesFor = (section: string): FeaturePage[] => FEATURE_PAGES.filter((p) => p.section === section);

/** Features whose public page is elsewhere on the site. */
export const OTHER_FEATURES: Record<string, FeatureLink> = {
  "questionnaire-builder": { href: "/tools/questionnaire-builder", name: "Questionnaire Builder", line: "Write the questions and export them to KoBo or REDCap.", icon: ListChecks, tone: "gold" },
  literature: { href: "/literature", name: "Literature Explorer", line: "Search PubMed, Europe PMC, OpenAlex and more at once.", icon: ICONS.literature, tone: "violet" },
  citations: { href: "/citations", name: "Citation Formatter", line: "Format citations in APA, Vancouver, Harvard and more.", icon: ICONS.references, tone: "ocean" },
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
