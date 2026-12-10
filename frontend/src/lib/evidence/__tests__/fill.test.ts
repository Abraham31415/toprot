import { describe, expect, it } from "vitest";
import { buildFillUser, FILL_CHARS, FILL_COLUMNS, FillSchema, pickFillPassages, verifyFill } from "../fill";
import type { Passage } from "@/lib/pdf/qa";

const P = (n: number, page: number, text: string): Passage => ({ n, documentId: "doc", title: "Kenya ROP cohort", page, text });
const passages = [
  P(1, 1, "Retinopathy of prematurity in Nairobi: a prospective cohort study of infants born before 32 weeks."),
  P(2, 3, "We enrolled 312 preterm infants at Kenyatta National Hospital between 2019 and 2021."),
  P(3, 6, "Any ROP was found in 18.3% of infants; severe ROP was associated with oxygen exposure (OR 2.4)."),
  P(4, 8, "The single-centre design limits how far these findings can be generalised."),
];

describe("verifyFill", () => {
  it("keeps a value whose quote is in the cited excerpt, with that excerpt's page and the stored words", () => {
    const r = verifyFill({ cells: [{ column: "population", value: "312 preterm infants, Kenyatta National Hospital", excerpt: 2, quote: "We enrolled 312 preterm infants at Kenyatta National Hospital" }] }, passages);
    expect(r.dropped).toBe(0);
    expect(r.proposals).toEqual([{ column: "population", label: "Population and setting", value: "312 preterm infants, Kenyatta National Hospital", quote: "We enrolled 312 preterm infants at Kenyatta National Hospital", page: 3 }]);
  });

  it("drops a value whose quote is not in the paper, even if the value sounds right", () => {
    const r = verifyFill({ cells: [
      { column: "findings", value: "ROP in 18.3%", excerpt: 3, quote: "ROP was found in 25% of the infants studied" },
      { column: "design", value: "Randomised trial", excerpt: 1, quote: "a randomised controlled trial of oxygen targets" },
    ] }, passages);
    expect(r.proposals).toEqual([]);
    expect(r.dropped).toBe(2);
  });

  it("finds a quote in another excerpt when the cited number is wrong, and reports the right page", () => {
    const r = verifyFill({ cells: [{ column: "limitations", value: "Single centre", excerpt: 1, quote: "single-centre design limits how far these findings" }] }, passages);
    expect(r.proposals[0]).toMatchObject({ column: "limitations", page: 8 });
  });

  it("accepts typographic differences and an ellipsis within one excerpt", () => {
    const r = verifyFill({ cells: [{ column: "exposure", value: "Oxygen exposure", excerpt: 3, quote: "Any ROP was found in 18.3% … associated with oxygen exposure" }] }, passages);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0].quote).toContain("associated with oxygen exposure");
  });

  it("keeps one value per column, in table order, and drops empty values", () => {
    const r = verifyFill({ cells: [
      { column: "findings", value: "18.3% had ROP", excerpt: 3, quote: "Any ROP was found in 18.3% of infants" },
      { column: "design", value: "Prospective cohort", excerpt: 1, quote: "a prospective cohort study of infants born before 32 weeks" },
      { column: "findings", value: "OR 2.4 for oxygen", excerpt: 3, quote: "severe ROP was associated with oxygen exposure (OR 2.4)" },
      { column: "outcome", value: "   ", excerpt: 3, quote: "Any ROP was found in 18.3% of infants" },
    ] }, passages);
    expect(r.proposals.map((p) => [p.column, p.value])).toEqual([["design", "Prospective cohort"], ["findings", "18.3% had ROP"]]);
    expect(r.dropped).toBe(1);
  });

  it("clips a long value to a table-cell length", () => {
    const r = verifyFill({ cells: [{ column: "design", value: "word ".repeat(400), excerpt: 1, quote: "a prospective cohort study of infants" }] }, passages);
    expect(r.proposals[0].value.length).toBeLessThanOrEqual(600);
    expect(r.proposals[0].value.endsWith("...")).toBe(true);
  });

  it("never proposes the researcher's own Notes column", () => {
    expect(FILL_COLUMNS.map((c) => c.id)).not.toContain("notes");
    expect(FillSchema.safeParse({ cells: [{ column: "notes", value: "x", excerpt: 1, quote: "y" }] }).success).toBe(false);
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
  it("wraps the paper's text as untrusted data with numbered excerpts and pages", () => {
    const u = buildFillUser({ label: "Otieno 2022", title: "ROP in Nairobi" }, passages.slice(0, 1));
    expect(u).toContain("[Excerpt 1] Kenya ROP cohort (PDF page 1)");
    expect(u).toMatch(/^<untrusted|untrusted/);
  });
});
