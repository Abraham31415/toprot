import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { excludedTable, includedTable, sofFor } from "../report-data";

// A small stand-in for the database: each table is a list of rows, and eq / in / range filter and slice them as PostgREST would.
function fakeDb(tables: Record<string, Record<string, unknown>[]>): SupabaseClient {
  const query = (name: string) => {
    let rows = [...(tables[name] ?? [])];
    let missing = !(name in tables);
    const q: Record<string, unknown> = {};
    const self = () => q;
    Object.assign(q, {
      select: (cols: string) => { if (cols.includes("reviewer_id") && tables[`${name}:no_reviewer`]) missing = true; return q; },
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
      in: (c: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[c])); return q; },
      is: self, order: self, limit: self,
      range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q; },
      maybeSingle: () => Promise.resolve(missing ? { data: null, error: { code: "42P01" } } : { data: rows[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => res(missing ? { data: null, error: { code: "42P01" } } : { data: rows, error: null }),
    });
    return q;
  };
  return { from: query } as unknown as SupabaseClient;
}

const S = "study";
const ref = (id: string, author: string, year: number, title: string) => ({ id, study_id: S, authors: [author], author_details: null, title, year, doi: null, pmid: null, journal: null, volume: null, issue: null, pages: null, url: null, display_order: 0 });

describe("review report tables", () => {
  const tables = {
    study_references: [ref("r1", "Okello A", 2021, "Trial one"), ref("r2", "Namata B", 2020, "Trial two"), ref("r3", "Okello A", 2022, "Trial one follow-up"), ref("x1", "Smith C", 2019, "Wrong population")],
    reference_screening: [
      { study_id: S, reference_id: "r1", full_text: "include", exclusion_reason: null }, { study_id: S, reference_id: "r2", full_text: "include", exclusion_reason: null },
      { study_id: S, reference_id: "r3", full_text: "include", exclusion_reason: null }, { study_id: S, reference_id: "x1", full_text: "exclude", exclusion_reason: "Wrong population" },
    ],
    review_report_links: [{ study_id: S, reference_id: "r3", main_reference_id: "r1" }],
    review_extraction_forms: [{ study_id: S, fields: [{ key: "country", label: "Country", type: "text" }, { key: "n1", label: "N", type: "integer", perOutcome: true }], outcomes: [], dataset_id: null }],
    study_review_settings: [{ study_id: S, dual_extraction: true }],
    review_extraction_records: [
      { study_id: S, reference_id: "r1", values: { country: "Uganda" }, reviewer_id: null },
      { study_id: S, reference_id: "r1", values: { country: "Kenya" }, reviewer_id: "someone" },
      { study_id: S, reference_id: "r2", values: { country: "Tanzania" }, reviewer_id: null },
    ],
  };
  it("lists included studies once, with study-level fields from the agreed data and their other reports", async () => {
    const t = await includedTable(fakeDb(tables), S);
    expect(t.columns).toEqual(["Study", "Country", "Other reports"]);
    expect(t.rows).toEqual([["Namata 2020", "Tanzania", ""], ["Okello 2021", "Uganda", "Okello 2022"]]);
  });
  it("lists reports excluded at full text with their reasons", async () => {
    const t = await excludedTable(fakeDb(tables), S);
    expect(t.rows).toEqual([["Smith 2019", "Wrong population", "Wrong population"]]);
  });
  it("says when GRADE is not set up yet", async () => {
    const t = await sofFor(fakeDb(tables), S);
    expect(t.notes?.[0]).toMatch(/20270320090000_review_grade\.sql/);
  });
});

describe("review tables and figures in a saved manuscript", () => {
  const M = "11111111-1111-4111-8111-111111111111";
  const cell = { type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] };
  const table = (attrs: Record<string, unknown>) => ({ type: "doc", content: [{ type: "table", attrs, content: [{ type: "tableRow", content: [cell] }] }] });
  it("keeps which review table or figure each one is, and refuses unknown ones", async () => {
    const { validateDoc } = await import("@/lib/writing/doc");
    expect(validateDoc(table({ linkedReview: "sof" })).content[0].attrs).toEqual({ linkedReview: "sof" });
    expect(() => validateDoc(table({ linkedReview: "javascript:alert(1)" }))).toThrow(/unknown review table/);
    const fig = validateDoc({ type: "doc", content: [{ type: "figure", attrs: { path: `${M}/${M}/${M}.png`, width: 600, height: 400, linkedReview: "rob_traffic_rob2" } }] }, M);
    expect(fig.content[0].attrs?.linkedReview).toBe("rob_traffic_rob2");
  });
});
