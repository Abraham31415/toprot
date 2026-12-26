import { describe, expect, it } from "vitest";
import { compactRef, expandRef, importCollectionName, planFileImport } from "../file-import";
import { allRows } from "@/lib/supabase/all-rows";
import type { FileItem } from "@/lib/refs/parse-file";
import type { Ref } from "@/lib/refs/model";

const ref = (title: string, extra: Partial<Ref> = {}): Ref => ({ type: "article-journal", title, authors: [{ family: "Okello", given: "J" }], year: 2021, ...extra });
const item = (r: Ref): FileItem => ({ ref: r, tags: [] });

describe("planning a file import into Screening", () => {
  it("skips records already in the review set and repeats within the file, and counts them", () => {
    const existing = [compactRef(ref("Prevalence of refractive error in Kampala schools", { doi: "10.1000/abc" }))];
    const file = [
      item(ref("A different title, same DOI", { doi: "10.1000/ABC" })), // same DOI as the review set
      item(ref("Spectacle compliance after school screening")),
      item(ref("Spectacle compliance after school screening.")), // repeat of the record above
      item(ref("Trachoma in Karamoja")),
      item(ref("   ")), // no title
    ];
    const plan = planFileImport(existing, file);
    expect(plan.unique.map((u) => u.ref.title)).toEqual(["Spectacle compliance after school screening", "Trachoma in Karamoja"]);
    expect(plan.duplicates).toBe(2);
    expect(plan.noTitle).toBe(1);
    // Records identified = saved + duplicates + no title.
    expect(plan.unique.length + plan.duplicates + plan.noTitle).toBe(file.length);
  });
  it("keeps the review set's record when a title matches one there", () => {
    const plan = planFileImport([compactRef(ref("Trachoma in Karamoja"))], [item(ref("Trachoma in Karamoja"))]);
    expect(plan.unique).toHaveLength(0);
    expect(plan.duplicates).toBe(1);
  });
  it("compacts and expands a record without losing what duplicate checks need", () => {
    const r = ref("X", { doi: "10.1/x", pmid: "123" });
    expect(expandRef(compactRef(r))).toEqual({ type: "article-journal", title: "X", authors: [{ family: "Okello" }], year: 2021, doi: "10.1/x", pmid: "123" });
  });
  it("names the collection after the database and date", () => {
    expect(importCollectionName("  Embase   via Ovid ", "2026-12-20")).toBe("Embase via Ovid 2026-12-20");
  });
});

describe("reading every row", () => {
  it("reads page after page until a short page", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i);
    const asked: [number, number][] = [];
    const r = await allRows<number>(async (from, to) => { asked.push([from, to]); return { data: rows.slice(from, to + 1), error: null }; });
    expect(r.data).toHaveLength(2500);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it("stops at an error with what it has", async () => {
    const r = await allRows<number>(async (from) => (from ? { data: null, error: new Error("x") } : { data: Array(1000).fill(1), error: null }));
    expect(r.data).toHaveLength(1000);
    expect(r.error).toBeTruthy();
  });
});
