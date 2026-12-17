import { countWordsIn, eachTextBlock, type Doc, type DocNode } from "./doc";
import { DEFAULT_LAYOUT, type Layout } from "./layout";

// Target journals for an original research article: the journal's citation style (an official CSL style id), its submission layout,
// and the limits and extra sections its instructions for authors set. Journals change their rules, so every profile links to the
// instructions and the editor says to check them before submitting. A limit is only listed where it is a stated limit; when it is
// missing the check says so instead of guessing.

export type JournalSection = { title: string; hint: string; aliases?: string[]; subsections?: string[] };
export type Journal = {
  id: string; name: string; publisher: string;
  /** An official CSL style id (see lib/csl/style-index.json). */
  styleId: string;
  /** The journal's instructions for authors. */
  url: string;
  abstract: { words?: number; headings?: string[] };
  /** Main text (introduction to discussion or conclusions). */
  words?: number;
  references?: number;
  /** Tables and figures together. */
  displays?: number;
  keywords?: [number, number];
  /** Sections or statements the journal asks for besides IMRaD. */
  sections: JournalSection[];
};

const LANCET_SUMMARY = ["Background", "Methods", "Findings", "Interpretation", "Funding"];
const RESEARCH_IN_CONTEXT: JournalSection = { title: "Research in context", hint: "Three short parts: Evidence before this study (how you searched and what you found), Added value of this study, and Implications of all the available evidence." };
const IMRAD_ABSTRACT = ["Background", "Methods", "Results", "Conclusions"];
const BMC_DECLARATIONS: JournalSection = {
  title: "Declarations",
  hint: "Each of its headings is required, even when the answer is \"Not applicable\".",
  subsections: ["Ethics approval and consent to participate", "Consent for publication", "Availability of data and materials", "Competing interests", "Funding", "Authors' contributions", "Acknowledgements"],
};
const AUTHOR_SUMMARY: JournalSection = { title: "Author summary", hint: "A plain-language summary for non-specialists, separate from the abstract." };
const bmc = (id: string, name: string, styleId: string, springerId: number): Journal => ({
  id, name, publisher: "BMC (Springer Nature)", styleId, url: `https://link.springer.com/journal/${springerId}/submission-guidelines`,
  abstract: { words: 350, headings: IMRAD_ABSTRACT }, keywords: [3, 10], sections: [BMC_DECLARATIONS],
});

// Checked against the journals' instructions (or, where a publisher blocks automated reading, search excerpts of them) in December 2026.
// A number the instructions did not confirm is left out, so the check says to see the instructions rather than enforce a guess.
export const JOURNALS: Journal[] = [
  { id: "lancet", name: "The Lancet", publisher: "Elsevier (Lancet)", styleId: "the-lancet", url: "https://www.thelancet.com/lancet/information-for-authors",
    abstract: { headings: LANCET_SUMMARY }, words: 3500, references: 30, sections: [RESEARCH_IN_CONTEXT] },
  { id: "lancet-global-health", name: "The Lancet Global Health", publisher: "Elsevier (Lancet)", styleId: "the-lancet", url: "https://www.thelancet.com/langlo/information-for-authors",
    abstract: { headings: LANCET_SUMMARY }, sections: [RESEARCH_IN_CONTEXT] },
  { id: "lancet-infectious-diseases", name: "The Lancet Infectious Diseases", publisher: "Elsevier (Lancet)", styleId: "the-lancet-infectious-diseases", url: "https://www.thelancet.com/laninf/information-for-authors",
    abstract: { headings: LANCET_SUMMARY }, words: 3500, references: 30, sections: [RESEARCH_IN_CONTEXT] },
  { id: "eclinicalmedicine", name: "eClinicalMedicine", publisher: "Elsevier (Lancet)", styleId: "eclinicalmedicine", url: "https://www.thelancet.com/eclinm/information-for-authors",
    abstract: { headings: LANCET_SUMMARY }, words: 5000, references: 30, sections: [RESEARCH_IN_CONTEXT] },
  { id: "nejm", name: "The New England Journal of Medicine", publisher: "Massachusetts Medical Society", styleId: "the-new-england-journal-of-medicine", url: "https://www.nejm.org/author-center/article-types",
    abstract: { words: 250, headings: IMRAD_ABSTRACT }, words: 2700, references: 40, displays: 5, sections: [] },
  { id: "jama", name: "JAMA", publisher: "American Medical Association", styleId: "jama", url: "https://jamanetwork.com/journals/jama/pages/instructions-for-authors",
    abstract: { words: 350, headings: ["Importance", "Objective", "Design, Setting, and Participants", "Main Outcomes and Measures", "Results", "Conclusions and Relevance"] },
    words: 3000, displays: 5, sections: [{ title: "Key Points", hint: "Three parts, Question, Findings and Meaning, in 75 to 100 words." }] },
  { id: "bmj", name: "The BMJ", publisher: "BMJ", styleId: "bmj", url: "https://www.bmj.com/about-bmj/resources-authors/article-types/research",
    abstract: { headings: ["Objective", "Design", "Setting", "Participants", "Main outcome measures", "Results", "Conclusions"] },
    sections: [{ title: "What this study adds", hint: "A box after the abstract: What is already known on this topic, What this study adds, and how it might affect research, practice or policy.", aliases: ["What is already known on this topic", "What this paper adds", "Summary box"] }] },
  { id: "bmj-open", name: "BMJ Open", publisher: "BMJ", styleId: "bmj-open", url: "https://bmjopen.bmj.com/pages/authors",
    abstract: { words: 300, headings: ["Objectives", "Design", "Setting", "Participants", "Results", "Conclusions"] },
    sections: [{ title: "Strengths and limitations of this study", hint: "Up to five short bullet points on the methods (not the results), placed after the abstract." }] },
  { id: "bmj-global-health", name: "BMJ Global Health", publisher: "BMJ", styleId: "bmj", url: "https://gh.bmj.com/pages/authors",
    abstract: { headings: ["Introduction", "Methods", "Results", "Conclusions"] },
    sections: [{ title: "Summary box", hint: "After the abstract: What is already known on this topic; What this study adds; How this study might affect research, practice or policy.", aliases: ["Key questions", "What is already known on this topic"] }] },
  { id: "plos-one", name: "PLOS ONE", publisher: "PLOS", styleId: "plos-one", url: "https://journals.plos.org/plosone/s/submission-guidelines",
    abstract: { words: 300 }, sections: [] },
  { id: "plos-medicine", name: "PLOS Medicine", publisher: "PLOS", styleId: "plos-medicine", url: "https://journals.plos.org/plosmedicine/s/submission-guidelines",
    abstract: { words: 500, headings: ["Background", "Methods and findings", "Conclusions"] }, sections: [] },
  { id: "plos-global-public-health", name: "PLOS Global Public Health", publisher: "PLOS", styleId: "plos", url: "https://journals.plos.org/globalpublichealth/s/submission-guidelines",
    abstract: { words: 500 }, sections: [] },
  { id: "plos-ntds", name: "PLOS Neglected Tropical Diseases", publisher: "PLOS", styleId: "plos-neglected-tropical-diseases", url: "https://journals.plos.org/plosntds/s/submission-guidelines",
    abstract: { words: 300, headings: ["Background", "Methodology/Principal Findings", "Conclusions/Significance"] },
    sections: [{ ...AUTHOR_SUMMARY, hint: "150 to 200 words for non-specialists, after the abstract." }] },
  bmc("bmc-public-health", "BMC Public Health", "bmc-public-health", 12889),
  bmc("bmc-medicine", "BMC Medicine", "bmc-medicine", 12916),
  bmc("bmc-infectious-diseases", "BMC Infectious Diseases", "bmc-infectious-diseases", 12879),
  bmc("bmc-pregnancy-and-childbirth", "BMC Pregnancy and Childbirth", "bmc-pregnancy-and-childbirth", 12884),
  bmc("bmc-health-services-research", "BMC Health Services Research", "bmc-health-services-research", 12913),
  bmc("bmc-pediatrics", "BMC Pediatrics", "bmc-pediatrics", 12887),
  bmc("bmc-medical-education", "BMC Medical Education", "bmc-medical-education", 12909),
  bmc("malaria-journal", "Malaria Journal", "malaria-journal", 12936),
  { id: "ajtmh", name: "The American Journal of Tropical Medicine and Hygiene", publisher: "ASTMH", styleId: "the-american-journal-of-tropical-medicine-and-hygiene", url: "https://www.ajtmh.org/page/authorinstructions",
    abstract: {}, sections: [] },
  { id: "bulletin-who", name: "Bulletin of the World Health Organization", publisher: "WHO", styleId: "bulletin-of-the-world-health-organization", url: "https://www.who.int/publications/journals/bulletin/contributors/guidelines-for-contributors",
    abstract: { words: 250, headings: ["Objective", "Methods", "Findings", "Conclusion"] }, words: 3000, references: 50, sections: [] },
  { id: "pamj", name: "The Pan African Medical Journal", publisher: "PAMJ", styleId: "the-pan-african-medical-journal", url: "https://www.panafrican-med-journal.com//view/content.php?item=ifa",
    abstract: { words: 250, headings: ["Background", "Methods", "Results", "Conclusion"] }, words: 4000, references: 50, displays: 4, keywords: [1, 10],
    sections: [{ title: "What is known about this topic", hint: "Up to three bullet points, then What this study adds, also up to three bullet points.", aliases: ["What is already known on this topic", "What this study adds"] }] },
  { id: "annals-of-global-health", name: "Annals of Global Health", publisher: "Ubiquity Press", styleId: "annals-of-global-health", url: "https://annalsofglobalhealth.org/en/about/submissions",
    abstract: { words: 300, headings: ["Background", "Objective", "Methods", "Findings", "Conclusions"] }, words: 5000, sections: [] },
  { id: "jias", name: "Journal of the International AIDS Society", publisher: "Wiley (IAS)", styleId: "journal-of-the-international-aids-society", url: "https://onlinelibrary.wiley.com/page/journal/17582652/homepage/forauthors.html",
    abstract: { headings: ["Introduction", "Methods", "Results", "Conclusions"] }, sections: [] },
  { id: "aids", name: "AIDS", publisher: "Wolters Kluwer", styleId: "aids", url: "https://edmgr.ovid.com/aids/accounts/ifauth.htm",
    abstract: { headings: ["Objective", "Design", "Methods", "Results", "Conclusion"] }, words: 3500, displays: 5, sections: [] },
  { id: "cid", name: "Clinical Infectious Diseases", publisher: "Oxford University Press (IDSA)", styleId: "clinical-infectious-diseases", url: "https://academic.oup.com/cid/pages/General_Instructions",
    abstract: { words: 250, headings: IMRAD_ABSTRACT }, words: 3500, references: 50, keywords: [3, 10],
    sections: [{ title: "Key points", hint: "A summary of the article's main point in 40 words or fewer, on the title page.", aliases: ["Summary"] }] },
  { id: "ije", name: "International Journal of Epidemiology", publisher: "Oxford University Press", styleId: "international-journal-of-epidemiology", url: "https://academic.oup.com/ije/pages/General_Instructions",
    abstract: { words: 250, headings: IMRAD_ABSTRACT }, words: 3000, references: 50, displays: 8, keywords: [3, 10],
    sections: [{ title: "Key Messages", hint: "Three bullet points, one sentence each: the question, the main finding and why it matters. After the keywords, before the introduction." }] },
  { id: "scientific-reports", name: "Scientific Reports", publisher: "Springer Nature", styleId: "scientific-reports", url: "https://www.nature.com/srep/author-instructions/submission-guidelines",
    abstract: { words: 200 }, words: 4500, references: 60, displays: 8, sections: [] },
];

export const getJournal = (id: string | null | undefined): Journal | undefined => (id ? JOURNALS.find((j) => j.id === id) : undefined);
export const isJournalId = (v: unknown): v is string => typeof v === "string" && JOURNALS.some((j) => j.id === v);

/** The layout most journals ask for at submission: double-spaced, 12 pt, not justified. The title page and contents are left as they are. */
export function submissionLayout(current: Layout): Layout {
  return { ...current, font: DEFAULT_LAYOUT.font, size: 12, lineSpacing: 2, margins: "normal", justify: false, toc: false };
}

// ---- Fit: the manuscript against the journal's limits ----

const inline = (n: DocNode): string => (n.type === "text" ? n.text ?? "" : (n.content ?? []).map(inline).join(""));
const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
const MAIN = /^(introduction|background|methods?|materials and methods|methodology|results|findings|discussion|conclusions?)\b/;
const ABSTRACT = /^(abstract|summary|structured summary)$/;
const KEYWORDS = /^key ?words\b\s*:?\s*/i;

type Block = { heading: string; level: number; top: string; blocks: DocNode[] };

/** Blocks grouped under the heading they follow, each with its top-level heading. Text before the first heading has no heading. */
function grouped(doc: Doc): Block[] {
  const out: Block[] = [{ heading: "", level: 0, top: "", blocks: [] }];
  const levels = doc.content.filter((b) => b.type === "heading").map((b) => Number(b.attrs?.level ?? 1));
  const topLevel = levels.length ? Math.min(...levels) : 1;
  let top = "";
  for (const b of doc.content) {
    if (b.type === "heading") {
      const level = Number(b.attrs?.level ?? 1);
      const title = inline(b).trim();
      if (level <= topLevel) top = title;
      out.push({ heading: title, level, top, blocks: [] });
    } else out[out.length - 1].blocks.push(b);
  }
  return out;
}

const words = (blocks: DocNode[]) => { let n = 0; for (const b of blocks) eachTextBlock(b, (t) => { n += countWordsIn(t); }); return n; };
const texts = (blocks: DocNode[]) => { const t: string[] = []; for (const b of blocks) eachTextBlock(b, (s) => t.push(s)); return t; };
const countNodes = (doc: DocNode, type: string): number => (doc.type === type ? 1 : 0) + (doc.content ?? []).reduce((n, c) => n + countNodes(c, type), 0);

export type FitStatus = "ok" | "over" | "missing" | "unknown";
export type FitItem = { id: string; label: string; status: FitStatus; detail: string };

/** Each of the journal's limits and required parts, checked against the manuscript. `references` is the number of references cited. */
export function journalFit(doc: Doc, j: Journal, references: number): FitItem[] {
  const groups = grouped(doc);
  const out: FitItem[] = [];
  const fmt = (n: number) => n.toLocaleString("en-GB");
  const limit = (id: string, label: string, n: number, max: number | undefined, unit: string) => out.push(max === undefined
    ? { id, label, status: "unknown", detail: `${fmt(n)}${unit ? ` ${unit}` : ""}. No limit recorded here: check the instructions.` }
    : { id, label, status: n > max ? "over" : "ok", detail: `${fmt(n)} of ${fmt(max)}${unit ? ` ${unit}` : ""}${n > max ? `: ${fmt(n - max)} over` : ""}.` });

  // Abstract: its words, and its headings (as subheadings or as labels starting a paragraph).
  const abs = groups.filter((g) => g.top && ABSTRACT.test(norm(g.top)));
  if (!abs.length) out.push({ id: "abstract", label: "Abstract", status: "missing", detail: "Add a heading called Abstract (or Summary) above it." });
  else {
    limit("abstract", "Abstract", words(abs.flatMap((g) => g.blocks)), j.abstract.words, "words");
    if (j.abstract.headings) {
      const raw = [...abs.map((g) => g.heading), ...texts(abs.flatMap((g) => g.blocks))];
      const lines = raw.map(norm);
      // A heading counts as a subheading, at the start of a paragraph, or as a label with a colon inside one ("... Methods: We ...").
      const labelled = (h: string) => new RegExp(`(^|[.;!?]\\s+|\\n)${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`, "i");
      const lacking = j.abstract.headings.filter((h) => !lines.some((l) => l.startsWith(norm(h))) && !raw.some((t) => labelled(h).test(t)));
      out.push({ id: "abstract-headings", label: "Abstract headings", status: lacking.length ? "missing" : "ok",
        detail: lacking.length ? `Missing: ${lacking.join(", ")}. Use these as subheadings or as labels (\"${lacking[0]}:\").` : `${j.abstract.headings.join(", ")}.` });
    } else out.push({ id: "abstract-headings", label: "Abstract headings", status: "ok", detail: "A single paragraph without headings." });
  }

  // Main text: from Introduction (or Background) to the Discussion or Conclusions, subsections included.
  limit("words", "Main text", words(groups.filter((g) => g.top && MAIN.test(norm(g.top))).flatMap((g) => g.blocks)), j.words, "words");
  limit("references", "References", references, j.references, "cited");
  limit("displays", "Tables and figures", countNodes(doc, "table") + countNodes(doc, "figure"), j.displays, "");

  if (j.keywords) {
    const line = texts(doc.content).find((t) => KEYWORDS.test(t.trim()));
    const kwHeading = groups.find((g) => /^key ?words$/.test(norm(g.heading)));
    const raw = line ? line.trim().replace(KEYWORDS, "") : kwHeading ? texts(kwHeading.blocks).join("; ") : null;
    const n = raw ? raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean).length : 0;
    const [lo, hi] = j.keywords;
    out.push({ id: "keywords", label: "Keywords", status: !raw ? "missing" : n < lo || n > hi ? "over" : "ok",
      detail: !raw ? `Add a line starting "Keywords:" with ${lo} to ${hi} keywords after the abstract.` : `${n} keyword${n === 1 ? "" : "s"} (${lo} to ${hi} asked for).` });
  }

  for (const s of missingSections(doc, j, true)) out.push({ id: `section:${s.title}`, label: s.title, status: s.present ? "ok" : "missing", detail: s.present ? "Present." : s.subsections?.length ? `${s.hint} Headings: ${s.subsections.join("; ")}.` : s.hint });
  return out;
}

/** The journal's extra sections, with whether the manuscript has a heading for each. With `all` false, only the missing ones. */
export function missingSections(doc: Doc, j: Journal, all = false): (JournalSection & { present: boolean })[] {
  const heads = doc.content.filter((b) => b.type === "heading").map((b) => norm(inline(b)));
  return j.sections
    .map((s) => ({ ...s, present: [s.title, ...(s.aliases ?? [])].some((t) => heads.some((h) => h.startsWith(norm(t)))) }))
    .filter((s) => all || !s.present);
}

/** Headings for the journal's missing sections (and their subheadings), each with an empty paragraph to write in. */
export function sectionNodes(sections: JournalSection[]): DocNode[] {
  const heading = (text: string, level: number): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
  return sections.flatMap((s): DocNode[] => [
    heading(s.title, 1),
    ...(s.subsections?.length ? s.subsections.flatMap((t) => [heading(t, 2), { type: "paragraph" }]) : [{ type: "paragraph" }]),
  ]);
}
