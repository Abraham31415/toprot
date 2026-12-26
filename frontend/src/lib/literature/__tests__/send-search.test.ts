import { describe, expect, it } from "vitest";
import { PageError, RANKED_TOP, SEND_MAX, collectSearch, dedupeForSend, planSend, saveInBatches, sendCollectionName, sendSummary, sourceReach } from "../send-search";
import type { LitSource, SearchResult, Work } from "../types";

const W = (source: LitSource, n: number, over: Partial<Work> = {}): Work => ({ id: `${source}:${n}`, source, type: "article-journal", title: `Paper number ${n}`, authors: [], year: 2020, doi: `10.1000/${n}`, ...over });

/** A fake database: `total` records numbered from `from`, paged 25 at a time. */
const db = (source: LitSource, total: number, from = 0) => (page: number): SearchResult => ({
  source, total, page, pageSize: 25, notes: [], sentQuery: `${source} query`,
  works: Array.from({ length: Math.max(0, Math.min(25, total - (page - 1) * 25)) }, (_, i) => W(source, from + (page - 1) * 25 + i)),
});

describe("planning a send", () => {
  it("takes a counted database whole and the top 100 of a ranked one", () => {
    expect(planSend([{ source: "pubmed", total: 240 }, { source: "semanticscholar", total: 268432 }])).toEqual({
      plan: [{ source: "pubmed", total: 240, ranked: false, want: 240 }, { source: "semanticscholar", total: 268432, ranked: true, want: RANKED_TOP }], records: 340,
    });
    expect(planSend([{ source: "crossref", total: 40 }])).toMatchObject({ records: 40 });
  });
  it("refuses a search too big to send whole, or one past a database's paging limit, or an empty one", () => {
    expect(planSend([{ source: "pubmed", total: 4500 }, { source: "openalex", total: 600 }])).toEqual({ error: expect.stringContaining(`5,100 records; at most ${SEND_MAX.toLocaleString("en-GB")}`) });
    expect(sourceReach("europepmc")).toBe(625);
    expect(planSend([{ source: "europepmc", total: 700 }])).toEqual({ error: expect.stringContaining("only its first 625") });
    expect(planSend([{ source: "pubmed", total: 0 }])).toEqual({ error: "This search found no records to send." });
  });
});

describe("paging through a search", () => {
  it("pages each database to its end, ranked ones to the top 100, reporting progress", async () => {
    const asked: string[] = [];
    const dbs: Record<string, (p: number) => SearchResult> = { pubmed: db("pubmed", 60), crossref: db("crossref", 5000, 1000) };
    const progress: number[] = [];
    const r = await collectSearch(["pubmed", "crossref"], async (s, p) => { asked.push(`${s}${p}`); return dbs[s](p); }, { onProgress: (n) => progress.push(n) });
    if ("error" in r) throw new Error(r.error);
    expect(asked).toEqual(["pubmed1", "crossref1", "pubmed2", "pubmed3", "crossref2", "crossref3", "crossref4"]);
    expect(r.fetched.map((f) => f.works.length)).toEqual([60, 100]);
    expect(progress.at(-1)).toBe(160);
  });
  it("asks a failed page again after the wait the server named, then gives up before anything is written", async () => {
    const waits: number[] = [];
    let n = 0;
    const flaky = async (s: LitSource, p: number) => { if (p === 2 && n++ < 1) throw new PageError("busy", 429, 4); return db("pubmed", 40)(p); };
    const ok = await collectSearch(["pubmed"], flaky, { wait: async (ms) => { waits.push(ms); } });
    expect("error" in ok ? ok.error : ok.fetched[0].works.length).toBe(40);
    expect(waits).toEqual([4000]);
    const down = await collectSearch(["pubmed"], async (s, p) => { if (p === 2) throw new PageError("Europe PMC returned an error (503)", 502); return db("pubmed", 40)(p); }, { wait: async () => {} });
    expect(down).toEqual({ error: expect.stringContaining("did not return page 2 of the search (Europe PMC returned an error (503)). Nothing was saved or logged.") });
    const bad = await collectSearch(["pubmed"], async () => { throw new PageError("Enter a keyword", 400); }, { wait: async () => { throw new Error("no wait for a 400"); } });
    expect("error" in bad).toBe(true);
  });
  it("stops a database that runs out before its count", async () => {
    const r = await collectSearch(["openalex"], async (s, p) => (p === 1 ? db("openalex", 60)(1) : { ...db("openalex", 60)(p), works: [] }));
    expect("error" in r ? r : r.fetched[0].works.length).toBe(25);
  });
  it("refuses before paging when the search is too big", async () => {
    const r = await collectSearch(["pubmed"], async (s, p) => db("pubmed", 9000)(p));
    expect(r).toEqual({ error: expect.stringContaining("at most 5,000") });
  });
});

describe("removing duplicates", () => {
  it("adds each paper once, counts the rest as duplicates, and keeps every database's records identified", () => {
    const r = dedupeForSend([
      { source: "pubmed", works: [W("pubmed", 1), W("pubmed", 2), W("pubmed", 2)] },
      { source: "openalex", works: [W("openalex", 2), W("openalex", 3)] },
    ]);
    expect(r.identified).toEqual({ pubmed: 3, openalex: 2 });
    expect(r.duplicates).toBe(2);
    expect(r.unique.map((w) => [w.id, w.foundIn])).toEqual([["pubmed:1", ["pubmed"]], ["pubmed:2", ["pubmed", "openalex"]], ["openalex:3", ["openalex"]]]);
    // PRISMA: identified minus duplicates removed is what is sent.
    expect(5 - r.duplicates).toBe(r.unique.length);
  });
});

describe("naming and reporting a send", () => {
  it("names the collection after the search within 80 characters", () => {
    expect(sendCollectionName("PubMed", "cataract  Uganda", "2026-12-15")).toBe("PubMed: cataract Uganda (2026-12-15)");
    const long = sendCollectionName("All databases", "x".repeat(200), "2026-12-15");
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long).toMatch(/^All databases: x+… \(2026-12-15\)$/);
    expect(sendCollectionName("OpenAlex", "", "2026-12-15")).toBe("OpenAlex: search (2026-12-15)");
  });
  it("reports records identified, duplicates removed and what did not get in", () => {
    expect(sendSummary({ identified: 340, crossDuplicates: 30, saved: 300, inProject: 5, failed: 3, notReached: 2, firstFailure: "No source returned this record" }, "C"))
      .toBe('340 records identified, 35 duplicates removed (30 found more than once, 5 already in the project), 300 added to "C". 3 could not be saved (No source returned this record), 2 not reached.');
    expect(sendSummary({ identified: 1, crossDuplicates: 0, saved: 1, inProject: 0, failed: 0, notReached: 0 }, "C")).toBe('1 record identified, 0 duplicates removed, 1 added to "C".');
  });
});

describe("saving in batches", () => {
  const items = Array.from({ length: 60 }, (_, i) => W("pubmed", i));
  it("saves every batch and keeps the failures to try again", async () => {
    const r = await saveInBatches(items, async (b) => ({ saved: b.length - 1, skipped: [], failed: [{ reason: "gone" }], referenceIds: b.map((_, j) => (j === 0 ? null : "id")) }), 25);
    expect(r).toMatchObject({ saved: 57, failed: 3, notReached: 0, firstFailure: "gone" });
    expect(r.remaining.map((w) => w.id)).toEqual(["pubmed:0", "pubmed:25", "pubmed:50"]);
  });
  it("stops at a rate limit, reporting the rest as not reached", async () => {
    let call = 0;
    const r = await saveInBatches(items, async (b) => (call++ === 0
      ? { saved: 25, skipped: [], failed: [], referenceIds: b.map(() => "id") }
      : { saved: 10, skipped: [1, 2], failed: [{ reason: "limited" }], referenceIds: b.map((_, j) => (j < 12 ? "id" : null)) }), 25);
    expect(r).toMatchObject({ saved: 35, inProject: 2, failed: 1, notReached: 12 + 10 });
    expect(r.remaining).toHaveLength(13 + 10);
  });
  it("stops when the server refuses, with everything left not reached", async () => {
    const r = await saveInBatches(items, async () => ({ error: "Sign in", saved: 0, skipped: [], failed: [] }), 25);
    expect(r).toMatchObject({ saved: 0, notReached: 60, error: "Sign in" });
  });
});
