import { CHECKLISTS, STATUS_LABEL, type ItemStatus } from "@/lib/checklists/data";
import { safeSegment } from "@/lib/package/build";
import { citationCheck } from "@/lib/writing/checks";
import { chapterKind, partWords } from "@/lib/writing/cut-article";
import type { DocNode } from "@/lib/writing/doc";
import { getJournal, journalFit, limitsFor, type FitItem } from "@/lib/writing/journals";
import { readyList } from "@/lib/writing/ready";
import { getTemplate } from "@/lib/writing/templates";
import { once } from "./once";
import { DEMO_PROTOCOL } from "./study";
import { DEMO_REFERENCES, demoArticle, demoDissertation, sectionOf } from "./writing";

// What the manuscript builder answers for the made-up article: where each part came from, how it fits a journal, what is left to do, and
// the files at the end. All of it comes from the app's own code.

export const ARTICLE_TITLE = DEMO_PROTOCOL.study_title!;

const count = (nodes: DocNode[], type: string): number => nodes.reduce((n, x) => n + (x.type === type ? 1 : 0) + count(x.content ?? [], type), 0);

export type Part = { title: string; words: number; tables: number; citations: number };
const partsOf = (doc: ReturnType<typeof demoDissertation>): Part[] => partWords(doc).filter((p) => p.words > 0).map((p) => { const body = sectionOf(doc, p.title); return { ...p, tables: count(body, "table"), citations: count(body, "citation") }; });

/** The dissertation's chapters, the article's parts, and which part each chapter became (null when an article has no place for it). */
export const demoFlow = once(() => {
  const { doc, used } = demoArticle(), to = partsOf(doc);
  return { from: partsOf(demoDissertation()).map((p) => ({ ...p, to: used.includes(p.title) ? to.find((t) => chapterKind(t.title) === chapterKind(p.title))!.title : null })), to };
});

const cited = () => { const ids = new Set<string>(), walk = (n: DocNode) => { if (n.type === "citation") for (const i of n.attrs?.items as { id: string }[]) ids.add(i.id); n.content?.forEach(walk); }; demoArticle().doc.content.forEach(walk); return ids.size; };
const fitFor = (id: string) => { const j = getJournal(id)!; return { journal: j, fit: journalFit(demoArticle().doc, limitsFor(j, "original")!, cited(), { title: ARTICLE_TITLE }) }; };

const COUNTED: Record<string, string> = { title: "characters", abstract: "words", words: "words", references: "", displays: "" };
const num = (s: string) => Number(s.replace(/,/g, ""));
/** The article against one journal's instructions: each limit as numbers to draw, what the app has no limit for, and the parts still to add. */
export function demoJournal(id: string) {
  const { journal, fit } = fitFor(id);
  const limits = fit.flatMap((f) => {
    const m = f.id in COUNTED && /^([\d,]+) of ([\d,]+)/.exec(f.detail);
    return m ? [{ label: f.label, have: num(m[1]), limit: num(m[2]), over: f.status === "over", unit: COUNTED[f.id] }] : [];
  });
  return { journal, limits, unknown: fit.filter((f) => f.status === "unknown").map((f) => f.label.toLowerCase()), missing: fit.filter((f) => f.status === "missing") };
}

const STROBE = CHECKLISTS.find((c) => c.id === "strobe")!;
/** The researcher's marks: what the article does not report yet, and one item that does not apply. */
const MARKS: Record<string, ItemStatus> = Object.fromEntries(STROBE.items.map((i) => [i.key, "reported"]));
Object.assign(MARKS, { 9: "missing", 17: "not_applicable", 19: "missing", 21: "missing", 22: "missing" });
export const demoChecklist = () => ({ name: STROBE.name, items: STROBE.items.map((i) => ({ ...i, status: MARKS[i.key] })), words: STATUS_LABEL });

/** "Ready to submit?" for a journal, with the journal's own list of what to fix. */
export function demoReady(id: string) {
  const { journal, fit } = fitFor(id);
  return {
    journal,
    items: readyList({
      journal: journal.name, fit, journalStyleId: journal.styleId, styleId: journal.styleId, review: null,
      citations: citationCheck(demoArticle().doc, DEMO_REFERENCES.map((r) => ({ id: String(r.id), title: String(r.title), hasAbstract: true, hasPdf: false }))),
      reporting: { name: STROBE.name, total: STROBE.items.length, marks: MARKS },
    }),
    fix: fit.filter((f): f is FitItem => f.status === "over" || f.status === "missing"),
  };
}

/** The article templates, with the guideline each is written to and its headings. */
export const demoTemplates = () => ([
  ["observational_article", "Observational"], ["trial_article", "Trial"], ["diagnostic_accuracy_article", "Diagnostic"], ["qualitative_article", "Qualitative"], ["systematic_review", "Review"], ["case_report", "Case report"],
] as const).map(([id, name]) => { const t = getTemplate(id); return { id, name, guideline: /^[A-Z]+/.exec(t.guideline ?? "")?.[0] ?? "", sections: t.sections.map((s) => ({ title: s.title, level: s.level })) }; });

/** The ZIP file, with the folders and file names the app gives it (app/api/studies/[id]/package). */
export const DEMO_PACKAGE = {
  name: `${safeSegment("Myopia survey")}_package.zip`,
  folders: [
    { name: "manuscripts", files: ["Myopia_article.docx", "Dissertation.docx"] },
    { name: "references", files: ["references.ris", "references.bib"] },
    { name: "protocol", files: ["consent_form.docx", "data_dictionary.docx"] },
    { name: "questionnaires", files: ["Myopia_survey_v1.docx", "Myopia_survey_v1_xlsform.xlsx", "Myopia_survey_v1_codebook.csv"] },
    { name: "analyses", files: ["01_Prevalence_of_myopia.csv", "01_Prevalence_of_myopia.py"] },
    { name: "data", files: ["myopia_survey_v5.csv", "myopia_survey_v5_dictionary.csv"] },
  ],
};
