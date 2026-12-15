// Single source of truth for the public website: URLs, navigation, and which features are
// actually built. Marketing pages read feature status from here so the site never advertises
// a capability that does not exist.

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.toprot.org").replace(/\/$/, "");
export const SITE_NAME = "ToProt";
export const SITE_TITLE = "ToProt | Research Protocol & Study Design Platform";
export const SITE_DESCRIPTION =
  "Design research protocols, explore scientific literature, manage citations, analyse study data, and generate research instruments and statistical templates.";

// Optional public contact address. Left unset until the owner chooses one; pages degrade gracefully.
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";

/** Official ToProt profiles. The footer, contact page and Organization structured data all read this list. */
export const SOCIAL_LINKS = [
  { id: "linkedin", label: "LinkedIn", href: "https://www.linkedin.com/company/145522282/" },
  { id: "x", label: "X", href: "https://x.com/toprotapp" },
  { id: "facebook", label: "Facebook", href: "https://www.facebook.com/profile.php?id=61596914377172" },
  { id: "youtube", label: "YouTube", href: "https://www.youtube.com/@toprot" },
] as const;

/** True when at least one research guide is published (set at build time in next.config.ts). */
export const HAS_PUBLISHED_GUIDES = process.env.NEXT_PUBLIC_HAS_PUBLISHED_GUIDES === "1";

type NavLink = { readonly href: string; readonly label: string };
const RESOURCES: NavLink[] = HAS_PUBLISHED_GUIDES ? [{ href: "/resources", label: "Resources" }] : [];

/** The few links that matter most, always visible. "Resources" appears only once a guide is published. */
export const PRIMARY_NAV: readonly NavLink[] = [
  { href: "/features", label: "Features" },
  { href: "/tools", label: "Research Tools" },
  { href: "/literature", label: "Literature" },
  ...RESOURCES,
  { href: "/pricing", label: "Pricing" },
];

/** Secondary pages, kept one click away in the "More" menu (and in the footer). */
export const MORE_NAV = [
  { href: "/how-it-works", label: "How it works", hint: "From idea to protocol" },
  { href: "/examples", label: "Examples", hint: "A sample study" },
  { href: "/docs", label: "Documentation", hint: "Guides to using ToProt" },
] as const;

/** Pages that belong to a primary link without sharing its address, so the right link shows as current. */
const NAV_ALSO: Record<string, readonly string[]> = { "/tools": ["/tools", "/calculator"], "/literature": ["/literature", "/citations"] };
export const isNavActive = (href: string, pathname: string | null): boolean =>
  !!pathname && (NAV_ALSO[href] ?? [href]).some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** Every top-level link, for places that list them all (the footer keeps these reachable). */
export const NAV_LINKS = [...PRIMARY_NAV, ...MORE_NAV] as const;

export type FeatureStatus = "available" | "planned";

export interface Feature {
  slug: string;
  name: string;
  status: FeatureStatus;
  summary: string;
  details: string[];
}

export const FEATURES: Feature[] = [
  {
    slug: "protocol-builder",
    name: "Research Protocol Builder",
    status: "available",
    summary: "Structured sections for identity, objectives, population, variables, statistics, data collection and ethics.",
    details: [
      "Enter study details once in guided sections instead of free-form documents.",
      "Text sections save automatically after you stop typing. Objectives and variables save when you select Save, and unsaved changes are flagged.",
      "A completion tracker shows which sections still need attention.",
      "Lock a protocol version when it is final, with supervisor review built in.",
    ],
  },
  {
    slug: "methodology-validation",
    name: "Methodology Validation",
    status: "available",
    summary: "Deterministic consistency checks across your protocol, plus optional AI reviewer questions.",
    details: [
      "Rule-based checks flag structural problems, such as missing fields and variable roles that do not match the design.",
      "Optional AI reviewer questions are phrased as prompts for your own judgement. They never score or approve a protocol.",
      "AI review uses a limited monthly credit allowance. Everything else works without it.",
    ],
  },
  {
    slug: "sample-size",
    name: "Sample Size Calculator",
    status: "available",
    summary: "Nine study designs with a stress test showing how required N moves with dropout and effect size.",
    details: [
      "Single proportion, single mean, two proportions, two means, paired means, correlation, sensitivity and specificity, an odds ratio and a cohort relative risk.",
      "Free to use without an account at /calculator.",
      "Results can be saved straight into a study protocol.",
    ],
  },
  {
    slug: "reference-manager",
    name: "Reference Manager",
    status: "available",
    summary: "Keep a study's references organised: look up, import, tag, group, de-duplicate and export.",
    details: [
      "Add references by DOI or PubMed ID (details come from Crossref and PubMed), by typing them in, from the Literature Explorer, or by importing RIS, BibTeX or EndNote XML files.",
      "Import from your own Zotero library using a read-only key that stays in your browser. Mendeley and EndNote are supported through their file exports. Live Mendeley sync is not available.",
      "Edit details, add tags and notes, group references into collections, search and filter, find and merge duplicates, and export to RIS, BibTeX, EndNote XML or CSV.",
      "Format a bibliography in any style from the official Citation Style Language repository, or use the Citation Formatter to turn [@key] markers in your text into formatted citations. To cite your references inside a manuscript, use the Academic Writing Editor.",
    ],
  },
  {
    slug: "document-generation",
    name: "Document Generation",
    status: "available",
    summary: "Generate research instruments and documents from the protocol you already entered.",
    details: [
      "Data dictionary, KoBo form, REDCap form, Stata skeleton, table shells, methods paragraph, ethics package and consent form.",
      "Documents are built from your structured protocol so they stay consistent with each other.",
      "Always review generated documents before use. They are drafts for the researcher to check.",
    ],
  },
  {
    slug: "study-tracking",
    name: "Milestones and Deviation Tracking",
    status: "available",
    summary: "Track study milestones, log protocol deviations and generate a deviation report.",
    details: [
      "A milestone tracker shows where a study is.",
      "Log deviations as they happen and produce a report from the log.",
      "Supervisors can review their students' studies.",
    ],
  },
  {
    slug: "academic-editor",
    name: "Academic Writing Editor",
    status: "available",
    summary: "Write manuscripts inside a study, with citations from its references, an automatic bibliography, autosave and version history.",
    details: [
      "A rich-text editor (headings, lists, tables, figures with captions) with starting structures for research proposals, original articles, systematic reviews (PRISMA 2020 headings), case reports (CARE headings), theses, dissertations and conference abstracts. Templates add headings only.",
      "Insert citations from the study's own references. The in-text citations and the reference list update when you change the citation style.",
      "Autosave, named versions and restore. Export to Word (.docx) or to PDF through your browser's print dialog.",
      "Spelling help comes from your browser. There is no AI writing in the editor, and it does not check or improve your reporting.",
    ],
  },
  {
    slug: "literature-explorer",
    name: "Literature Explorer",
    status: "available",
    summary: "Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref at once or one by one, with duplicates merged, and save records to a study.",
    details: [
      "Search all the databases at once, with duplicates merged and each paper showing which databases found it, or search one at a time. Search by keyword, title, author, journal, DOI and year, with filters for open access (where the source records it), work type and, in PubMed, study type, or use PubMed's advanced syntax.",
      "Follow a paper's citations forwards and backwards, and log each search to the project's Screening tab for a review. Buttons open the same search on Global Index Medicus, African Index Medicus and African Journals Online.",
      "Results are bibliographic records and abstracts only. ToProt does not hold full texts. A free-version link appears only when the source reports one.",
      "Export selected records to RIS, BibTeX, EndNote XML or CSV, build an evidence table, or save records to a study. Saved records are fetched again from their source so only verified details are stored.",
    ],
  },
  {
    slug: "pdf-library",
    name: "PDF Research Library",
    status: "available",
    summary: "Upload PDFs, search inside them, annotate, compare, and ask questions answered from their own text.",
    details: [
      "A private library: up to 400 pages per PDF. Free: 100 PDFs, 250 MB in total and 20 MB per PDF. Pro: 1,000 PDFs and 2 GB; Advanced: 2,000 PDFs and 5 GB; Teams: 5,000 PDFs and 20 GB shared by the team; 50 MB per PDF on paid plans. Private unless you share a PDF with the team of the study it is linked to.",
      "Text and basic metadata are read from each PDF. Scanned pages are read with OCR (English), which can misread characters, so quotes from them are marked.",
      "Search inside your PDFs, read page by page, highlight passages, add notes, and link a PDF to one of a study's references.",
      "Questions and paper comparisons use AI credits. Answers are drawn only from passages found in your PDFs, and every quote is checked against the PDF text. Verified quotes are shown separately from the AI's own wording, with the PDF page.",
      "Save an answer or comparison as a private note; its quotes are checked against your PDFs again when you save it. Download a comparison as a CSV file for a spreadsheet.",
    ],
  },
  {
    slug: "data-studio",
    name: "Data Studio",
    status: "available",
    summary: "Upload a dataset to a study, clean it, and run descriptive statistics, hypothesis tests, regression, ROC curves, survival analysis and more.",
    details: [
      "Import CSV, TSV, Excel (.xlsx) or JSON files. Cleaning steps are previewed first and saved as a new dataset version, and earlier versions stay in the history.",
      "Each analysis states its assumptions. A test-selection guide works from your research question and design, and AI never chooses the test.",
      "Export result tables and the data dictionary as CSV, charts as PNG or SVG, and a Python script that reproduces an analysis.",
      "Which analyses you can run depends on your plan: common tests on every plan, regression and diagnostic accuracy from Pro, survival analysis from Advanced.",
    ],
  },
  {
    slug: "meta-analysis",
    name: "Meta-analysis",
    status: "available",
    summary: "Pool study-level results in Data Studio with common-effect or random-effects models and a forest plot. Checked against the metafor package for R.",
    details: [
      "Odds ratios, risk ratios and risk differences from event counts, mean or standardised mean differences from means and SDs, or any estimate with its standard error.",
      "Reports Q, I², tau² and a prediction interval, with a methods paragraph you can adapt.",
      "Our automated tests compare the results with metafor output on published example datasets.",
    ],
  },
  {
    slug: "data-linking",
    name: "Protocol to Data Linking",
    status: "available",
    summary: "Link each protocol variable to the dataset column that holds it, then compare dataset versions and record where each one came from.",
    details: [
      "Matching names are suggested, and you confirm every link before it is saved.",
      "Compare two versions of a dataset column by column, and check a dataset against the variables in your protocol.",
      "A lineage view records which version was derived from which.",
    ],
  },
  {
    slug: "reporting-checklists",
    name: "Reporting Checklists",
    status: "available",
    summary: "Work through CONSORT 2025, STROBE, PRISMA 2020, STARD and CARE item by item, noting where each is reported.",
    details: [
      "Mark each item as reported, not applicable, not yet reported or unsure, and record where it appears in your manuscript, such as Methods, page 6.",
      "CONSORT 2010 stays available for trials that started with it.",
      "The checklist records your own assessment. Nothing is scored automatically.",
    ],
  },
  {
    slug: "questionnaire-builder",
    name: "Questionnaire Builder",
    status: "available",
    summary: "Write questions, add skip logic, and get a printable questionnaire, a codebook and an XLSForm for KoBoToolbox or ODK.",
    details: [
      "Variable names and answer codes are assigned for you, and wording checks flag double-barrelled or leading questions.",
      "Skip logic asks a question only when an earlier answer matches, and becomes a relevant expression in the XLSForm.",
      "Free to use in the research tools. Preview the form in KoBoToolbox or ODK before collecting data.",
    ],
  },
  {
    slug: "supervisor-review",
    name: "Supervisor Review and Tasks",
    status: "available",
    summary: "Submit a protocol for review, discuss it in comment threads by section, and turn comments into tasks with owners and due dates.",
    details: [
      "Supervisors start a review, request changes or approve a version. The decision is theirs.",
      "Comment threads are tied to protocol sections and can be resolved.",
      "Supervisors see their students' projects in one place.",
    ],
  },
  {
    slug: "teams",
    name: "Teams",
    status: "available",
    summary: "A shared workspace for a research group: members and roles, shared projects, references and documents, team chat and an activity feed.",
    details: [
      "Invite members by email as administrators, members or guests.",
      "Projects, references and documents can be shared with the whole team.",
      "See the pricing page for the Teams plan.",
    ],
  },
  {
    slug: "ai-assistant",
    name: "AI Research Assistant",
    status: "available",
    summary: "Ask for help on your own project: brainstorming, protocol and methodology review, literature summaries, writing and analysis planning.",
    details: [
      "Eleven tasks. The assistant reads your protocol, saved references, uploaded PDFs and manuscripts through limited, read-only tools. It cannot change anything in your project.",
      "Every answer is labelled as AI. Sources it points to are checked against your documents, and quotations are verified word for word. Anything citation-shaped that is not one of your saved references is removed, so it cannot invent a reference.",
      "A server-side router picks a lighter or stronger model for each request. Each request has hard limits on input, output, steps, document reads, cost and frequency. It uses AI credits and needs the AI service to be switched on.",
      "It is an aid, not an authority. It does not approve, score or replace your supervisor or ethics committee.",
    ],
  },
];

export const LEGAL_LAST_UPDATED = "15 December 2026";
