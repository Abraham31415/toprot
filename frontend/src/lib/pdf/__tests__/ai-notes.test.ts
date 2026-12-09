import { describe, expect, it } from "vitest";
import { AnswerContentSchema, ComparisonContentSchema, comparisonCsv, noteTitle, pageKey, pagesOf, reverifyAnswer, reverifyComparison, type PageText } from "../ai-notes";
import { COMPARE_FIELDS, NOT_STATED, type AskResult, type VerifiedCell, type VerifiedPaper } from "../qa";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const PAGE = "Among 300 infants screened, the prevalence of retinopathy of prematurity was 18% (95% CI 14-23).";
const pages = new Map<string, PageText>([[pageKey(A, 3), { text: PAGE, ocr: false }], [pageKey(B, 1), { text: "This was a cohort of 120 preterm infants in Kampala.", ocr: true }]]);
const lookup = (d: string, p: number) => pages.get(pageKey(d, p));
const titles = new Map([[A, "Real title A"], [B, "Real title B"]]);

const answer: AskResult = {
  found: true, note: null,
  points: [
    { statement: "Prevalence was 18%.", status: "verified", quote: "the prevalence of retinopathy of prematurity was 18%", documentId: A, title: "Edited title", page: 3, numbersNotInQuote: [] },
    { statement: "It was 40%.", status: "verified", quote: "the prevalence was 40%", documentId: A, title: "x", page: 3, numbersNotInQuote: [] },
    { statement: "AI view.", status: "unverified", quote: "planted quote", documentId: A, page: 3, numbersNotInQuote: [] },
  ],
  sources: [{ n: 1, documentId: A, title: "x", page: 3, text: PAGE }, { n: 2, documentId: A, title: "x", page: 3, text: "Text that is not on the page." }],
};

function cells(over: Partial<Record<VerifiedCell["field"], Partial<VerifiedCell>>>): VerifiedCell[] {
  return COMPARE_FIELDS.map((f) => ({ field: f.id, label: f.label, value: NOT_STATED, status: "not_stated", numbersNotInQuote: [], ...over[f.id] } as VerifiedCell));
}
const papers: VerifiedPaper[] = [
  { n: 1, documentId: A, title: "Paper A", cells: cells({ sample_size: { value: "300 infants", status: "verified", quote: "Among 300 infants screened", page: 3 }, main_findings: { value: "=HYPERLINK(\"http://x\")", status: "verified", quote: "made-up words", page: 3 } }) },
  { n: 2, documentId: B, title: "Paper B, \"quoted\"", cells: cells({ design: { value: "Cohort", status: "verified", quote: "This was a cohort of 120 preterm infants", page: 1 }, outcomes: { value: "-ROP", status: "unverified", numbersNotInQuote: ["5"] } }) },
];

describe("re-checking a note before it is saved", () => {
  it("keeps quotes that are on the page, downgrades the rest, and drops sources that are not page text", () => {
    const r = reverifyAnswer(answer, lookup, titles);
    expect(r.points.map((p) => p.status)).toEqual(["verified", "unverified", "unverified"]);
    expect(r.points[0]).toMatchObject({ quote: "the prevalence of retinopathy of prematurity was 18%", title: "Real title A" });
    expect(r.points[1].quote).toBeUndefined();
    expect(r.points[2].quote).toBeUndefined(); // an unverified point never carries a quote
    expect(r.sources).toHaveLength(1);
    expect(r.sources[0].title).toBe("Real title A");
  });

  it("treats a page that cannot be read (another user's PDF, say) as not verified", () => {
    const r = reverifyAnswer(answer, () => undefined, new Map());
    expect(r.points.every((p) => p.status === "unverified")).toBe(true);
    expect(r.sources).toEqual([]);
  });

  it("re-checks every comparison cell against its own paper and takes the OCR flag from the database", () => {
    const r = reverifyComparison(papers, lookup, titles);
    const a = Object.fromEntries(r[0].cells.map((c) => [c.field, c]));
    const b = Object.fromEntries(r[1].cells.map((c) => [c.field, c]));
    expect(a.sample_size.status).toBe("verified");
    expect(a.main_findings).toMatchObject({ status: "unverified", quote: undefined });
    expect(b.design).toMatchObject({ status: "verified", ocr: true });
    expect(r.map((p) => p.title)).toEqual(["Real title A", "Real title B"]);
    // A quote is only accepted from the paper's own pages.
    const swapped = reverifyComparison([{ ...papers[1], cells: cells({ design: { value: "x", status: "verified", quote: "Among 300 infants screened", page: 3 } }) }], lookup, titles);
    expect(swapped[0].cells.find((c) => c.field === "design")!.status).toBe("unverified");
  });

  it("lists the pages it needs", () => {
    expect(pagesOf(answer)).toEqual([{ documentId: A, page: 3 }]);
    expect(pagesOf({ papers }).sort((x, y) => x.page - y.page)).toEqual([{ documentId: B, page: 1 }, { documentId: A, page: 3 }]);
  });

  it("refuses content that is not an answer or a comparison", () => {
    expect(AnswerContentSchema.safeParse(answer).success).toBe(true);
    expect(ComparisonContentSchema.safeParse({ papers }).success).toBe(true);
    expect(ComparisonContentSchema.safeParse({ papers: [papers[0]] }).success).toBe(false);
    expect(AnswerContentSchema.safeParse({ ...answer, points: [{ ...answer.points[0], documentId: "not-a-uuid" }] }).success).toBe(false);
    expect(AnswerContentSchema.safeParse({ ...answer, extra: "<script>" }).success).toBe(true); // unknown keys are dropped by zod
    expect("extra" in AnswerContentSchema.parse({ ...answer, extra: 1 })).toBe(false);
  });
});

describe("note titles", () => {
  it("uses the question, or the papers compared, within 200 characters", () => {
    expect(noteTitle("answer", "  What   sample size?  ")).toBe("What sample size?");
    expect(noteTitle("answer", "")).toBe("AI answer");
    expect(noteTitle("answer", "q".repeat(500))).toHaveLength(200);
    expect(noteTitle("comparison", null, [{ title: "A" }, { title: "B" }])).toBe("Comparison: A / B");
  });
});

describe("comparison CSV", () => {
  const csv = comparisonCsv(papers);
  const lines = csv.replace(/^﻿/, "").trimEnd().split("\r\n");

  it("has a UTF-8 byte-order mark, a header and one row per paper and field", () => {
    expect(csv.startsWith("﻿")).toBe(true);
    expect(lines[0]).toBe("Paper,Field,AI summary,Status,Quote from the paper,PDF page,Text source");
    expect(lines).toHaveLength(1 + 2 * COMPARE_FIELDS.length);
    expect(lines).toContain('Paper A,Sample size,300 infants,Verified quote,Among 300 infants screened,3,PDF text');
  });

  it("quotes commas and quotation marks, and makes formula-like text safe", () => {
    expect(csv).toContain('"Paper B, ""quoted"""');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(",'-ROP,Not verified (AI interpretation),,,");
    expect(csv).not.toMatch(/(^|,)=/m);
  });

  it("leaves out quotes and pages that were not verified, and blanks 'not stated' cells", () => {
    expect(csv).toContain("made-up words"); // the CSV trusts statuses set by the server...
    expect(comparisonCsv(reverifyComparison(papers, lookup, titles))).not.toContain("made-up words"); // ...which drop quotes not on the page
    expect(comparisonCsv([{ ...papers[1], cells: cells({ design: { value: "x", status: "unverified", quote: "stray", page: 9 } }) }, papers[0]])).not.toMatch(/stray|,9,/);
    expect(lines).toContain("Paper A,Study design,,Not stated in the retrieved text,,,");
  });
});
