import { describe, expect, it } from "vitest";
import { citationCheck, citationIssueCount, sentencesOf, type CheckRef } from "../checks";
import { draftToNodes, completionNodes, printedPage, verifyDraft, type DraftSource } from "../ai";
import type { Doc, DocNode } from "../doc";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", C = "33333333-3333-4333-8333-333333333333", GONE = "44444444-4444-4444-8444-444444444444";
const t = (text: string): DocNode => ({ type: "text", text });
const cite = (...ids: string[]): DocNode => ({ type: "citation", attrs: { items: ids.map((id) => ({ id })) } });
const h = (text: string, level = 2): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });

const REFS: CheckRef[] = [
  { id: A, title: "Paper A", hasAbstract: true, hasPdf: false },
  { id: B, title: "Paper B", hasAbstract: false, hasPdf: false },
  { id: C, title: "Paper C", hasAbstract: false, hasPdf: true },
  { id: "d", title: "Never cited", hasAbstract: true, hasPdf: false },
];

describe("sentences with citations", () => {
  it("keeps a citation with the sentence it follows", () => {
    expect(sentencesOf("ROP is common \u0001. It blinds children. \u0001 More text here.")).toEqual(["ROP is common \u0001.", "It blinds children. \u0001", "More text here."]);
  });
});

describe("citation check before export", () => {
  const doc: Doc = { type: "doc", content: [
    h("Introduction"),
    p(t("About 18% of screened infants had ROP "), cite(A), t(". In Uganda, 39 of 214 infants had some stage of ROP. Prevalence was 12 per cent in Kenya. Screening began in 2015.")),
    p(t("Blindness from ROP is rising "), cite(B, GONE), t(".")),
    h("Methods"),
    p(t("We enrolled 214 infants, of whom 18% had ROP.")),
    h("Discussion"),
    p(t("Our rate matches Kenya "), cite(C), t(". The odds ratio was OR = 2.1 in one cohort.")),
  ] };
  const c = citationCheck(doc, REFS);
  it("finds figures in literature sections that cite nothing, but not in Methods or Results", () => {
    expect(c.statistics.map((x) => [x.section, x.sentence])).toEqual([
      ["Introduction", "In Uganda, 39 of 214 infants had some stage of ROP."],
      ["Introduction", "Prevalence was 12 per cent in Kenya."],
      ["Discussion", "The odds ratio was OR = 2.1 in one cohort."],
    ]);
  });
  it("finds citations to references no longer in the project", () => {
    expect(c.missing).toEqual([{ id: GONE, block: 2, sentence: "Blindness from ROP is rising." }]);
  });
  it("lists cited references with neither an abstract nor a PDF, and references never cited", () => {
    expect(c.unverifiable.map((r) => r.title)).toEqual(["Paper B"]);
    expect(c.neverCited.map((r) => r.title)).toEqual(["Never cited"]);
    expect(citationIssueCount(c)).toBe(5);
  });
  it("reports nothing for a clean manuscript", () => {
    const clean = citationCheck({ type: "doc", content: [h("Introduction"), p(t("ROP affects 18% of infants "), cite(A), t("."))] }, [REFS[0]]);
    expect(citationIssueCount(clean)).toBe(0);
    expect(clean.neverCited).toEqual([]);
  });
});

describe("page numbers from PDF pages", () => {
  it("maps a PDF page to the printed page only when the page range matches the PDF", () => {
    expect(printedPage("345-352", 8, 3)).toBe("347");
    expect(printedPage("345-52", 8, 8)).toBe("352");
    expect(printedPage("1123–1130", 8, 1)).toBe("1123");
    expect(printedPage("345-352", 9, 3)).toBeNull();
    expect(printedPage("e0123", 8, 3)).toBeNull();
    expect(printedPage("345-352", 8, 9)).toBeNull();
    expect(printedPage(null, 8, 3)).toBeNull();
    expect(printedPage("345-352", null, 3)).toBeNull();
  });
});

describe("draft citations show why they are there", () => {
  const sources: DraftSource[] = [
    { n: 1, kind: "reference", refId: A, label: "Okello 2021", text: "In Kampala, 18% of screened infants had ROP." },
    { n: 2, kind: "pdf", refId: C, label: "Mutua 2019, PDF page 3", text: "Prevalence of ROP was 12 per cent among screened infants in Nairobi.", page: 3, locator: "347" },
    { n: 3, kind: "protocol", refId: null, label: "Study protocol", text: "We will screen infants born before 32 weeks." },
  ];
  const known = [{ id: A, families: [] }, { id: C, families: [] }];
  const d = verifyDraft({ paragraphs: [{ sentences: [
    { text: "ROP affected 18% of screened infants in Kampala.", sources: [1], quotes: [{ source: 1, quote: "18% of screened infants had ROP" }] },
    { text: "In Nairobi, prevalence was 12 per cent.", sources: [2], quotes: [{ source: 2, quote: "words that are not there" }] },
    { text: "This study screens infants born before 32 weeks.", sources: [3] },
  ] }], gaps: [] }, sources, known);
  it("keeps quotes found word for word and marks the others as missing", () => {
    const [a, b, c] = d.paragraphs[0];
    expect(a.evidence).toEqual([{ refId: A, label: "Okello 2021", quote: "18% of screened infants had ROP" }]);
    expect(b.evidence).toEqual([{ refId: C, label: "Mutua 2019, PDF page 3", quote: null, page: 3 }]);
    expect(c.evidence).toEqual([]);
  });
  it("adds the printed page to a citation that relies on one page of a PDF", () => {
    expect(d.paragraphs[0][1].locators).toEqual({ [C]: "347" });
    expect(d.paragraphs[0][0].locators).toBeUndefined();
    const nodes = draftToNodes(d)[0].content!;
    expect(nodes.filter((n) => n.type === "citation").map((n) => n.attrs?.items)).toEqual([[{ id: A }], [{ id: C, locator: "347" }]]);
    expect(completionNodes({ text: "Prevalence was 12 per cent.", refIds: [C], sourceLabels: [], locators: { [C]: "347" } }, "x ")[1].attrs?.items).toEqual([{ id: C, locator: "347" }]);
  });
});
