import { describe, expect, it } from "vitest";
import {
  ABSTRACT_CELLS, ABSTRACT_ROWS, FILL_CHARS, abstractBatches, allAnswered, buildAbstractUser, buildFillUser, estimateCredits, fillColumns, keepWaiting, mergeSuggestions, neededColumns, numbersFound,
  pickFillPassages, readSuggestions, verifyAbstracts, verifyFill, type AbstractPaper, type CellSuggestion,
} from "../fill";
import type { Cells, CustomColumn } from "../model";
import type { Passage } from "@/lib/pdf/qa";
import { rowToRef } from "@/lib/refs/convert";

const P = (n: number, page: number, text: string): Passage => ({ n, documentId: "doc", title: "Kenya ROP cohort", page, text });
const passages = [
  P(1, 1, "Retinopathy of prematurity in Nairobi: a prospective cohort study of infants born before 32 weeks."),
  P(2, 3, "We enrolled 312 preterm infants at Kenyatta National Hospital between 2019 and 2021."),
  P(3, 6, "Any ROP was found in 18.3% of infants; severe ROP was associated with oxygen exposure (OR 2.4)."),
  P(4, 8, "The single-centre design limits how far these findings can be generalised."),
];
const PREV: CustomColumn = { id: "c_aaaa1111", label: "Prevalence (95% CI)", help: "Any ROP" };
const columns = fillColumns([PREV]);
const fill = (cells: { column: string; value: string; excerpt: number; quote: string }[]) => verifyFill({ cells }, passages, "r1", columns);
const got = (list: CellSuggestion[], column: string) => list.find((s) => s.column === column)!;
const S = (over: Partial<CellSuggestion>): CellSuggestion => ({ rowId: "r1", column: "design", state: "suggested", source: "abstract", value: "Cohort", quote: "cohort", page: null, ...over });

describe("fillColumns", () => {
  it("includes the project's own columns and never Notes", () => {
    expect(columns.map((c) => c.id)).toEqual(["design", "population", "exposure", "outcome", "findings", "limitations", "c_aaaa1111"]);
  });
});

describe("verifyFill", () => {
  it("answers every column asked for: a value with its page and stored words, or not stated", () => {
    const r = fill([{ column: "population", value: "312 preterm infants, Kenyatta National Hospital", excerpt: 2, quote: "We enrolled 312 preterm infants at Kenyatta National Hospital" }]);
    expect(r).toHaveLength(columns.length);
    expect(got(r, "population")).toEqual({ rowId: "r1", column: "population", state: "suggested", source: "pdf", value: "312 preterm infants, Kenyatta National Hospital", quote: "We enrolled 312 preterm infants at Kenyatta National Hospital", page: 3 });
    expect(got(r, "design")).toMatchObject({ state: "not_stated", value: null, quote: null });
  });
  it("drops a value whose quote is not in the paper, even if it sounds right", () => {
    const r = fill([{ column: "findings", value: "ROP in 18.3%", excerpt: 3, quote: "ROP was found in 25% of the infants studied" }, { column: "design", value: "Randomised trial", excerpt: 1, quote: "a randomised controlled trial of oxygen targets" }]);
    expect(got(r, "findings")).toMatchObject({ state: "unchecked", value: null });
    expect(got(r, "design").state).toBe("unchecked");
  });
  it("drops a value with a number the paper does not contain, even with a real quote", () => {
    expect(got(fill([{ column: "c_aaaa1111", value: "18.3% (95% CI 14.1 to 23.0)", excerpt: 3, quote: "Any ROP was found in 18.3% of infants" }]), "c_aaaa1111").state).toBe("unchecked");
    expect(got(fill([{ column: "c_aaaa1111", value: "18.3%", excerpt: 3, quote: "Any ROP was found in 18.3% of infants" }]), "c_aaaa1111").value).toBe("18.3%");
  });
  it("finds a quote in another excerpt when the cited number is wrong, and reports the right page", () => {
    expect(got(fill([{ column: "limitations", value: "Single centre", excerpt: 1, quote: "single-centre design limits how far these findings" }]), "limitations").page).toBe(8);
  });
  it("accepts typographic differences and an ellipsis within one excerpt", () => {
    expect(got(fill([{ column: "exposure", value: "Oxygen exposure", excerpt: 3, quote: "Any ROP was found in 18.3% … associated with oxygen exposure" }]), "exposure").quote).toContain("associated with oxygen exposure");
  });
  it("keeps the first confirmed value for a column and ignores columns not asked for", () => {
    const r = fill([
      { column: "findings", value: "ROP in 99%", excerpt: 3, quote: "Any ROP was found in 18.3% of infants" },
      { column: "findings", value: "OR 2.4 for oxygen", excerpt: 3, quote: "severe ROP was associated with oxygen exposure (OR 2.4)" },
      { column: "notes", value: "Good paper", excerpt: 1, quote: "a prospective cohort study" },
      { column: "c_zzzz9999", value: "x", excerpt: 1, quote: "a prospective cohort study" },
    ]);
    expect(got(r, "findings").value).toBe("OR 2.4 for oxygen");
    expect(r.map((s) => s.column)).toEqual(columns.map((c) => c.id));
  });
  it("clips a long value to a table-cell length", () => {
    const v = got(fill([{ column: "design", value: "word ".repeat(400), excerpt: 1, quote: "a prospective cohort study of infants" }]), "design").value!;
    expect(v.length).toBeLessThanOrEqual(600);
    expect(v.endsWith("...")).toBe(true);
  });
});

describe("numbersFound", () => {
  it("reads thousands separators, trailing zeros and middle dots as the same number", () => {
    expect(numbersFound("1200 people, 4.5%", "We studied 1,200 people; 4·50% had it")).toBe(true);
    expect(numbersFound("no numbers here", "")).toBe(true);
    expect(numbersFound("12%", "120 people")).toBe(false);
  });
  it("reads thousands written with a space, as PubMed's abstracts have them once their thin spaces are ordinary ones", () => {
    for (const v of ["1,431,534 people", "1431534", "1 431 534"]) expect(numbersFound(v, "The final sample included 1 431 534 people")).toBe(true);
    expect(numbersFound("431534", "The final sample included 1 431 534 people")).toBe(false);
    expect(numbersFound("100 in 2019", "in 2019 100 patients")).toBe(true);
    expect(numbersFound("2019100", "in 2019 100 patients")).toBe(false);
  });
});

describe("a reference saved with PubMed's character codes still in its abstract", () => {
  const row = { title: "Neuropathy in Kampala", authors: ["Gu&#xe9;rin R"], doi: null, pmid: "7", journal: null, year: 2020, volume: null, issue: null, pages: null, abstract: "Guillain-Barr&#xe9; syndrome was found in 18&#x2009;978 adults (12&#x2013;15%)." };
  const paper = (abstract: string): AbstractPaper => ({ n: 1, rowId: "r1", label: "Guérin 2020", title: row.title, abstract, columns: [columns[1]] });
  const answer = (quote: string) => ({ papers: [{ paper: 1, cells: [{ column: "population", value: "18,978 adults", quote }] }] });
  it("is read without them, so a quote is found and kept as people write it", () => {
    const abstract = rowToRef(row).abstract!;
    expect(abstract).toBe("Guillain-Barré syndrome was found in 18 978 adults (12–15%).");
    expect(verifyAbstracts(answer("Guillain-Barré syndrome was found in 18 978 adults"), [paper(abstract)])[0]).toMatchObject({ state: "suggested", value: "18,978 adults", quote: "Guillain-Barré syndrome was found in 18 978 adults" });
    expect(verifyAbstracts(answer("Guillain-Barré syndrome was found in 18 987 adults"), [paper(abstract)])[0].state).toBe("unchecked");
  });
  it("shows a quote kept from before without them", () => {
    const [s] = readSuggestions([{ row_id: "r1", column_key: "population", state: "suggested", source: "abstract", value: "Adults", quote: "Guillain-Barr&#xe9; syndrome", page: null }]);
    expect(s.quote).toBe("Guillain-Barré syndrome");
  });
});

describe("verifyAbstracts", () => {
  const paper = (n: number, rowId: string, abstract: string): AbstractPaper => ({ n, rowId, label: `Paper ${n}`, title: `Title ${n}`, abstract, columns: columns.slice(0, 2) });
  const papers = [paper(1, "a", "A cross-sectional survey of 450 adults in Gulu."), paper(2, "b", "A randomised trial in Mbarara.")];
  it("checks each paper against its own abstract only", () => {
    const r = verifyAbstracts({ papers: [
      { paper: 1, cells: [{ column: "design", value: "Cross-sectional survey", quote: "A cross-sectional survey of 450 adults" }] },
      { paper: 2, cells: [{ column: "population", value: "450 adults in Gulu", quote: "450 adults in Gulu" }] },
      { paper: 9, cells: [{ column: "design", value: "x", quote: "A randomised trial" }] },
    ] }, papers);
    expect(r).toHaveLength(4);
    expect(r.find((s) => s.rowId === "a" && s.column === "design")).toMatchObject({ state: "suggested", source: "abstract", page: null });
    expect(r.find((s) => s.rowId === "b" && s.column === "population")!.state).toBe("unchecked");
    expect(r.find((s) => s.rowId === "b" && s.column === "design")!.state).toBe("not_stated");
  });
  it("sends abstracts and column names as untrusted data, each column once", () => {
    const u = buildAbstractUser(papers);
    expect(u).toMatch(/untrusted/);
    expect(u.match(/- design: Study design/g)).toHaveLength(1);
    expect(u).toContain("[Paper 2] Paper 2");
  });
});

describe("neededColumns", () => {
  const ids = (cells: Cells, s: CellSuggestion[], source: "abstract" | "pdf", again = false) => neededColumns(cells, columns.slice(0, 2), s, source, again).map((c) => c.id);
  it("counts a label that only names the publication format as empty", () => {
    expect(ids({ design: "research-article" }, [], "abstract")).toEqual(["design", "population"]);
    expect(ids({ design: "research-article; Multicenter Study" }, [], "abstract")).toEqual(["population"]);
    expect(ids({ design: "Review", population: "article" }, [], "abstract")).toEqual([]);
  });
  it("asks only about empty cells", () => { expect(ids({ design: "Mine" }, [], "abstract")).toEqual(["population"]); });
  it("does not pay twice for an answer from the same source, but lets the PDF improve on the abstract", () => {
    const none = S({ state: "not_stated", value: null, quote: null });
    expect(ids({}, [none], "abstract")).toEqual(["population"]);
    expect(ids({}, [none], "pdf")).toEqual(["design", "population"]);
    expect(ids({}, [{ ...none, source: "pdf" }], "abstract")).toEqual(["population"]);
  });
  it("reads again on request, but not for a value still waiting to be checked", () => {
    expect(ids({}, [S({ state: "not_stated" })], "abstract", true)).toEqual(["design", "population"]);
    expect(ids({}, [S({})], "abstract", true)).toEqual(["population"]);
  });
  it("asks again for a used value the researcher has since cleared", () => { expect(ids({}, [S({ state: "used" })], "abstract")).toEqual(["design", "population"]); });
});

describe("allAnswered", () => {
  it("needs an answer from the same source for every cell asked about", () => {
    const asked = [{ rowId: "r1", columns: columns.slice(0, 2) }];
    expect(allAnswered(asked, [S({})], "abstract")).toBe(false);
    expect(allAnswered(asked, [S({}), S({ column: "population", state: "not_stated" })], "abstract")).toBe(true);
    expect(allAnswered(asked, [S({}), S({ column: "population" })], "pdf")).toBe(false);
  });
});

describe("suggestions", () => {
  it("never replaces a value waiting to be checked with no value", () => {
    const fresh = [S({ state: "not_stated", source: "pdf", value: null }), S({ column: "outcome", state: "not_stated", source: "pdf" })];
    expect(keepWaiting(fresh, [S({})]).map((s) => s.column)).toEqual(["outcome"]);
    expect(keepWaiting([S({ source: "pdf", value: "Prospective cohort" })], [S({})])).toHaveLength(1);
  });
  it("replaces the older suggestion for the same cell only", () => {
    const r = mergeSuggestions([S({}), S({ rowId: "r2" })], [S({ value: "New" })]);
    expect(r.map((s) => [s.rowId, s.value])).toEqual([["r2", "Cohort"], ["r1", "New"]]);
  });
});

describe("batches and estimates", () => {
  it("keeps every row, in order, within the size of one request", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: i, columns: i === 3 ? 16 : 2 }));
    const b = abstractBatches(rows);
    expect(b.flat().map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(Math.max(...b.map((x) => x.length))).toBeLessThanOrEqual(ABSTRACT_ROWS);
    expect(Math.max(...b.map((x) => x.reduce((n, r) => n + r.columns, 0)))).toBeLessThanOrEqual(ABSTRACT_CELLS);
  });
  it("shows far fewer credits for abstracts than for PDFs", () => {
    const rows = Array.from({ length: 30 }, () => ({ columns: 6 }));
    expect(estimateCredits("abstract", rows)).toBe(240);
    expect(estimateCredits("pdf", rows)).toBe(1410);
    expect(estimateCredits("abstract", [])).toBe(0);
  });
});

describe("pickFillPassages", () => {
  const chunk = (id: number, page: number, len = 100) => ({ chunk_id: id, page, idx: 0, text: "x".repeat(len) });

  it("sends the whole paper in reading order when it fits", () => {
    const all = [chunk(3, 3), chunk(1, 1), chunk(2, 2)];
    expect(pickFillPassages(all, []).map((c) => c.chunk_id)).toEqual([1, 2, 3]);
  });

  it("otherwise keeps the opening and the search hits within the budget, without duplicates, in reading order", () => {
    const all = Array.from({ length: 50 }, (_, i) => chunk(i + 1, i + 1, 3000));
    const hits = [all[30], all[1], all[30], all[45]];
    const out = pickFillPassages(all, hits);
    expect(out.map((c) => c.chunk_id)).toEqual([1, 2, 3, 4, 31, 46]);
    expect(out.reduce((n, c) => n + c.text.length, 0)).toBeLessThanOrEqual(FILL_CHARS);
  });
});

describe("buildFillUser", () => {
  it("wraps the columns and the paper's text as untrusted data with numbered excerpts and pages", () => {
    const u = buildFillUser({ label: "Otieno 2022", title: "ROP in Nairobi" }, passages.slice(0, 1), columns);
    expect(u).toContain("[Excerpt 1] Kenya ROP cohort (PDF page 1)");
    expect(u).toContain("- c_aaaa1111: Prevalence (95% CI) (Any ROP)");
    expect(u).toMatch(/^<untrusted|untrusted/);
  });
});
