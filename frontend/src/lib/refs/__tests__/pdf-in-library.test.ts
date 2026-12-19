import { describe, expect, it } from "vitest";
import { pdfsForDois, pdfsForReferences } from "../pdf-in-library";

describe("PDFs already in the user's library", () => {
  const refs = [
    { id: "r1", doi: "10.1000/ABC" },
    { id: "r2", doi: "https://doi.org/10.1000/xyz" },
    { id: "r3", doi: null },
    { id: "r4", doi: "10.1000/none" },
  ];

  it("matches a PDF linked to the reference, or else one with the same DOI", () => {
    const docs = [
      { id: "d1", reference_id: null, doi: "10.1000/abc" },
      { id: "d2", reference_id: "r3", doi: null },
      { id: "d3", reference_id: null, doi: "10.1000/XYZ" },
      { id: "d4", reference_id: "r2", doi: "10.1000/other" },
    ];
    expect(pdfsForReferences(refs, docs)).toEqual({ r1: "d1", r2: "d4", r3: "d2" });
  });

  it("offers nothing when the library is empty or has no match", () => {
    expect(pdfsForReferences(refs, [])).toEqual({});
    expect(pdfsForReferences(refs, [{ id: "d9", reference_id: "other", doi: "not a doi" }])).toEqual({});
  });

  it("finds a saved PDF for a search result by its DOI, however the DOI is written", () => {
    const docs = [
      { id: "d1", doi: "10.1000/ABC" },
      { id: "d2", doi: "10.1000/abc" },
      { id: "d3", doi: null },
    ];
    expect(pdfsForDois(["https://doi.org/10.1000/abc", "10.1000/none", null, "not a doi"], docs)).toEqual({ "10.1000/abc": "d1" });
    expect(pdfsForDois([], docs)).toEqual({});
  });
});
