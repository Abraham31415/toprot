import { describe, expect, it } from "vitest";
import { duplicateMap, samePaperAs } from "../duplicates";
import { chooseReference, escapeLike, linkNote, type RefMatch } from "../link";

const LIB = [
  { id: "a", title: "Retinopathy of prematurity among preterm infants in Uganda: a cohort study", doi: "10.1000/rop.2024" },
  { id: "b", title: "Supplementary appendix", doi: "10.1000/ROP.2024" },
  { id: "c", title: "Retinopathy of Prematurity Among Preterm Infants in Uganda - A Cohort Study", doi: "10.1101/2023.05.01.123" },
  { id: "d", title: "Oxygen saturation targets in extremely preterm infants", doi: null },
  { id: "e", title: "Introduction", doi: null },
  { id: "f", title: "Introduction", doi: null },
];

describe("samePaperAs", () => {
  it("flags the same DOI, whatever its case or form", () => {
    expect(samePaperAs({ title: "Untitled", doi: "https://doi.org/10.1000/rop.2024" }, LIB).filter((m) => m.reason === "doi").map((m) => m.id)).toEqual(["a", "b"]);
  });
  it("flags a preprint and the published paper by their title, even with different DOIs, DOI matches first", () => {
    expect(samePaperAs(LIB[0], LIB)).toEqual([
      { id: "b", title: "Supplementary appendix", reason: "doi" },
      { id: "c", title: LIB[2].title, reason: "title" },
    ]);
  });
  it("never matches itself, short generic titles or different papers", () => {
    expect(samePaperAs(LIB[3], LIB)).toEqual([]);
    expect(samePaperAs(LIB[4], LIB)).toEqual([]);
    expect(samePaperAs({ title: "Retinopathy of prematurity among preterm infants in Kenya: a cross-sectional survey", doi: null }, LIB)).toEqual([]);
  });
});

describe("duplicateMap", () => {
  it("marks each entry that has a probable twin", () => {
    const m = duplicateMap(LIB);
    expect([...m.keys()].sort()).toEqual(["a", "b", "c"]);
    expect(m.get("c")).toEqual({ id: "a", title: LIB[0].title, reason: "title" });
  });
});

describe("chooseReference", () => {
  const R = (id: string, studyId: string, doi: string | null): RefMatch => ({ id, studyId, studyTitle: `Study ${studyId}`, title: `Ref ${id}`, doi });
  it("links the only reference with the same DOI", () => {
    expect(chooseReference("10.1000/x_1", [R("r1", "s1", "10.1000/X_1"), R("r2", "s1", "10.1000/xa1")])).toEqual({ pick: R("r1", "s1", "10.1000/X_1"), ambiguous: 0 });
  });
  it("prefers the study the PDF was uploaded from, and links nothing when several studies cite it", () => {
    const both = [R("r1", "s1", "10.1000/x"), R("r2", "s2", "10.1000/x")];
    expect(chooseReference("10.1000/x", both, "s2").pick?.id).toBe("r2");
    expect(chooseReference("10.1000/x", both)).toEqual({ pick: null, ambiguous: 2 });
    expect(chooseReference("10.1000/x", both, "s3")).toEqual({ pick: null, ambiguous: 2 });
  });
  it("needs a valid DOI", () => {
    expect(chooseReference(null, [R("r1", "s1", null)])).toEqual({ pick: null, ambiguous: 0 });
    expect(chooseReference("not a doi", [R("r1", "s1", "not a doi")])).toEqual({ pick: null, ambiguous: 0 });
  });
});

describe("escapeLike", () => {
  it("escapes LIKE wildcards in a DOI", () => {
    expect(escapeLike("10.1000/a_b%c\\d")).toBe("10.1000/a\\_b\\%c\\\\d");
  });
});

describe("linkNote", () => {
  it("says what was linked, or why nothing was", () => {
    expect(linkNote({ studyTitle: "ROP study", referenceTitle: "ROP in Uganda" })).toBe('Linked to the reference "ROP in Uganda" in ROP study, which has the same DOI.');
    expect(linkNote({ ambiguous: 2 })).toMatch(/2 of your studies/);
    expect(linkNote(null)).toBeUndefined();
  });
});
