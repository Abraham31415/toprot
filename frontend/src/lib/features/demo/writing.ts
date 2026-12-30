import { readFileSync } from "node:fs";
import path from "node:path";
import { neededLocales, parseStyleMeta, type Locales } from "@/lib/csl/engine";
import type { AnalysisResult } from "@/lib/datastudio/engine/common";
import { DEFAULT_REPORT, formatCell } from "@/lib/datastudio/report-style";
import { toCslItem, type CslItem } from "@/lib/refs/convert";
import { cutArticle } from "@/lib/writing/cut-article";
import type { CitationRef, Doc, DocNode } from "@/lib/writing/doc";
import { formatManuscript } from "@/lib/writing/format";
import { linkedTableNode } from "@/lib/writing/linked-table";
import { numberTables } from "@/lib/writing/numbering";
import { planInsertions } from "@/lib/writing/results-fill";
import { buildTemplateDoc, getTemplate } from "@/lib/writing/templates";
import { demoResults } from "./analysis";
import { once } from "./once";
import { DEMO_HISTORY, DEMO_OBJECTIVES, DEMO_PROTOCOL, day } from "./study";

// What the dissertation and manuscript builders make of the made-up study: the dissertation from its protocol, with written chapters and
// its results in place, and the article cut from it. The builders' own code lays both out, and the citations go through the same engine
// as in the app. This file reads the citation styles from disk, so only pages drawn when the site is built may use it.

const id = (n: number) => `33333333-0000-4000-8000-${String(n).padStart(12, "0")}`;
const reference = (n: number, title: string, authors: [string, string][], journal: string, year: number, volume: string, issue: string, pages: string): CslItem =>
  toCslItem({ type: "article-journal", title, authors: authors.map(([family, given]) => ({ family, given })), journal, year, volume, issue, pages } as Parameters<typeof toCslItem>[0], id(n));

/** Made-up references, with names that say so. */
export const DEMO_REFERENCES: CslItem[] = [
  reference(1, "Myopia among school children: a sample reference", [["Example", "A."], ["Sample", "B."]], "Sample Journal of Demonstrations", 2024, "12", "3", "45-67"),
  reference(2, "Time outdoors and close work: a made-up survey", [["Placeholder", "C."], ["Example", "A."], ["Specimen", "D."]], "Journal of Worked Examples", 2023, "8", "1", "10-19"),
  reference(3, "Vision testing in classrooms: a sample guide", [["Specimen", "D."]], "Demonstration Reports", 2022, "5", "2", "88-94"),
];

const text = (t: string): DocNode => ({ type: "text", text: t });
const cite = (n: number): DocNode => ({ type: "citation", attrs: { items: [{ id: id(n) }] } });
const para = (...c: (string | DocNode)[]): DocNode => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? text(x) : x)) });

/** A sentence that cites one of the made-up references. */
export const sentence = (before: string, n: number, after: string): DocNode => para(before, cite(n), after);

/** What the researcher wrote, by heading. */
const WRITTEN: Record<string, DocNode[]> = {
  "Declaration": [para("I declare that this dissertation is my own work, and that it has not been submitted for a degree at any other university.")],
  "Abstract": [para("Background: Myopia is a common cause of poor distance vision in school children. Methods: 428 children in primary four to primary seven in Kampala answered a questionnaire and had an eye examination. Results: Myopia was found in 105 children (24.5%, 95% CI 20.7 to 28.8). Children who spent more time outdoors had lower odds of myopia (odds ratio 0.62 for each hour a day, 95% CI 0.46 to 0.83). Conclusion: About one child in four needed an eye examination and spectacles.")],
  "Acknowledgements": [para("I thank the children, their parents and the teachers who took part.")],
  "List of abbreviations": [para("CI: confidence interval. D: dioptres. REC: research ethics committee.")],
  "Background to the study": [para("Myopia (short-sightedness) is a common cause of poor distance vision in school children. Most of it can be corrected with spectacles ", cite(1), ".")],
  "Statement of the problem": [para("A child who cannot see the board clearly may fall behind in class without anyone knowing why. There are few recent figures for primary schools in Kampala.")],
  "Significance of the study": [para("The results show how many children need spectacles, and which classes to screen first.")],
  "Scope and delimitations": [para("The study covered children in primary four to primary seven at the selected schools, over one school year.")],
  "Chapter 2: Literature review": [
    para("School surveys have found that many children with myopia do not know they have it ", cite(1), ". Most are found only when a teacher or parent notices that they sit close to the board."),
    para("Time outdoors and close work are the two habits studied most often. Children who spend more of the day outdoors tend to have less myopia, and long hours of reading tend to go with more of it ", cite(2), "."),
  ],
  "Validity, reliability and rigour": [para("The questionnaire was tried out in one school outside the sample, and the examiners were trained together and tested each child in the same order ", cite(3), ".")],
  "Amendments and deviations": [para(`One amendment added a school, so that the study could reach its sample size. The committee approved it on ${day(DEMO_HISTORY.amendment.approved)}, before any child at that school took part.`)],
  "Chapter 5: Discussion of findings": [
    para("About one child in four had myopia. This is close to what earlier school surveys describe ", cite(1), ", and it means that a class of forty holds about ten children who may not see the board clearly."),
    para("Each extra hour outdoors went with lower odds of myopia, and each extra hour of close work with higher odds, after age, sex and a parent's myopia were taken into account. Earlier work points the same way ", cite(2), "."),
    para("Boys and girls did not differ clearly in their refractive error. The confidence interval for the difference includes zero."),
  ],
  "Chapter 6: Conclusions, implications and recommendations": [para("Myopia is common among primary school children in Kampala. Schools can find the children who need spectacles with a yearly vision test, and can plan time outdoors into the school day.")],
  "Theoretical or conceptual framework": [para("Time outdoors and close work are the habits studied. Age, sex and a parent with myopia are taken into account as possible confounders.")],
  "Limitations and further research": [para("The study measured everything at one time, so it cannot show which came first. A study that follows children over several years could.")],
};

export const nodeText = (n: DocNode): string => n.text ?? (n.content ?? []).map(nodeText).join("");
const isBlank = (n: DocNode | undefined) => n?.type === "paragraph" && !nodeText(n).trim();

/** A result's tables as the builder places them: the table's name, then the table. */
export const resultNodes = (r: AnalysisResult): DocNode[] => r.tables.flatMap((t) => [
  { type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: t.title }] },
  linkedTableNode(t, { analysisId: "", tableIndex: 0 }, (v, kind) => formatCell(v, kind, DEFAULT_REPORT)),
]);

export const demoDissertation = once((): Doc => {
  const start = buildTemplateDoc("dissertation", { ...DEMO_PROTOCOL, version: DEMO_HISTORY.version }), content: DocNode[] = [];
  start.content.forEach((n, i) => {
    const title = n.type === "heading" ? nodeText(n) : "";
    // The empty line a heading starts with makes way for the text.
    if (isBlank(n) && i > 0 && WRITTEN[nodeText(start.content[i - 1])]) return;
    content.push(n, ...(WRITTEN[title] ?? []));
  });
  const doc: Doc = { type: "doc", content }, results = [demoResults.prevalence(), demoResults.sexes(), demoResults.factors()];
  const groups = results.map((r, i) => ({ label: `Specific objective ${i + 1}`, description: DEMO_OBJECTIVES[i + 1].description, items: [{ key: String(i), nodes: resultNodes(r) }] }));
  for (const { index, nodes } of planInsertions(doc, groups).inserts) doc.content.splice(index, 0, ...nodes);
  return numberTables(doc);
});

export type Source = "protocol" | "results" | "written";
/** A document's chapters with their sections, and where the text under each chapter came from. */
export function chaptersOf(doc: Doc): { title: string; sections: string[]; from: Source[] }[] {
  const out: { title: string; sections: string[]; from: Set<Source> }[] = [];
  doc.content.forEach((n, i) => {
    if (n.type === "heading" && Number(n.attrs?.level) === 1) out.push({ title: nodeText(n), sections: [], from: new Set() });
    const chapter = out[out.length - 1];
    if (!chapter) return;
    if (n.type === "heading") { if (Number(n.attrs?.level) === 2) chapter.sections.push(nodeText(n)); }
    else if (n.type === "protocolBlock") chapter.from.add("protocol");
    else if (n.type === "table") chapter.from.add("results");
    else if (!isBlank(n) && doc.content[i + 1]?.type !== "table") chapter.from.add("written");
  });
  return out.map((c) => ({ ...c, from: [...c.from] }));
}

/** The outlines a report can start from, chapter by chapter. */
export const demoOutlines = () => (["dissertation", "thesis", "review_report", "study_report"] as const).map((id) => {
  const t = getTemplate(id), chapters: { title: string; sections: string[] }[] = [];
  for (const s of t.sections) if (s.level === 1) chapters.push({ title: s.title, sections: [] }); else chapters[chapters.length - 1].sections.push(s.title);
  return { id, name: t.name, chapters };
});

const REVIEWER = { name: "Demo Supervisor", at: "2026-10-06T11:20:00Z" };
const marked = (type: string, t: string): DocNode => ({ type: "text", text: t, marks: [{ type, attrs: REVIEWER }] });
/** The first paragraph of the discussion as a supervisor marked it, before the researcher accepted the changes. */
export const DEMO_REVIEW = {
  by: REVIEWER.name, when: new Date(REVIEWER.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }),
  paragraph: para(
    marked("deletion", "One child in four was myopic."), marked("insertion", "Myopia was found in 105 of the 428 children (24.5%)."), " This is close to what earlier school surveys describe ", cite(1),
    ", and it means that ", marked("comment", "a class of forty"), " holds about ten children who may not see the board clearly.",
  ),
  comment: { on: "a class of forty", text: "Is forty the usual class size in these schools? Please add where this comes from." },
};
/** Each suggested change in a paragraph, in order. */
export const changesIn = (n: DocNode) => (n.content ?? []).flatMap((c) => (c.marks ?? []).filter((m) => m.type === "insertion" || m.type === "deletion").map((m) => ({ kind: m.type, text: c.text ?? "" })));

/** The article the manuscript builder cuts from the dissertation, and the chapters it leaves out. */
export const demoArticle = once(() => cutArticle(demoDissertation(), getTemplate("observational_article").sections));

/** The blocks under a heading, up to the next heading of its level or above. The heading itself comes first. */
export function sectionOf(doc: Doc, heading: string): DocNode[] {
  const at = doc.content.findIndex((n) => n.type === "heading" && nodeText(n) === heading);
  if (at < 0) throw new Error(`No heading called ${heading}`);
  const level = Number(doc.content[at].attrs?.level), end = doc.content.findIndex((n, i) => i > at && n.type === "heading" && Number(n.attrs?.level) <= level);
  return doc.content.slice(at, end < 0 ? undefined : end).filter((n) => !isBlank(n));
}

const CSL_DIR = path.join(process.cwd(), "public", "csl");
const styles = new Map<string, { id: string; xml: string; locales: Locales }>();
function styleOf(styleId: string) {
  const hit = styles.get(styleId);
  if (hit) return hit;
  const xml = readFileSync(path.join(CSL_DIR, "styles", `${styleId}.csl`), "utf8"), locales: Locales = {};
  for (const l of new Set([...neededLocales(xml), "en-US"])) try { locales[l] = readFileSync(path.join(CSL_DIR, "locales", `locales-${l}.xml`), "utf8"); } catch { /* the engine falls back to en-US */ }
  const style = { id: styleId, xml, locales };
  styles.set(styleId, style);
  return style;
}
export const styleTitle = (styleId: string) => parseStyleMeta(styleOf(styleId).xml).title;

const formatted = new Map<string, { doc: Doc; references: string[] }>();
/** One paper as a style writes it: in the text, and in the reference list. */
export function citedAs(item: CslItem, styleId: string): { label: string; reference: string } {
  const f = formatManuscript({ type: "doc", content: [{ type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: String(item.id) }] } }] }] }, [item], styleOf(styleId));
  return { label: f.labels[0], reference: f.bibliographyHtml[0] };
}

/** A document with each citation written out in a style (in `attrs.label`), and its reference list. Kept, because reading a style is slow. */
export function inStyle(doc: Doc, styleId: string): { doc: Doc; references: string[] } {
  const key = `${styleId} ${JSON.stringify(doc)}`;
  if (!formatted.has(key)) formatted.set(key, format(doc, styleId));
  return formatted.get(key)!;
}
function format(doc: Doc, styleId: string): { doc: Doc; references: string[] } {
  const f = formatManuscript(doc, DEMO_REFERENCES, styleOf(styleId));
  let i = 0;
  const walk = (n: DocNode): DocNode => (n.type === "citation" ? { ...n, attrs: { items: n.attrs?.items as CitationRef[], label: f.labels[i++] } } : n.content ? { ...n, content: n.content.map(walk) } : n);
  return { doc: { type: "doc", content: doc.content.map(walk) }, references: f.bibliographyHtml };
}
