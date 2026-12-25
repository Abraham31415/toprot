import { describe, expect, it, vi } from "vitest";
import { chunkForUpload, sendInBatches } from "../import-batches";
import { parseReferenceFile, MAX_IMPORT } from "../parse-file";

describe("sending a large import in parts", () => {
  it("splits a full-size import (500 references with typical abstracts) into parts under Next's 1 MB action limit", () => {
    const abstract = "Background: ".concat("word ".repeat(360));
    const ris = Array.from({ length: MAX_IMPORT }, (_, i) => `TY  - JOUR\nTI  - Prevalence of visual impairment among school children in district ${i}\nAU  - Smith, John\nAU  - Doe, Jane\nPY  - 2020\nJO  - Ophthalmic Epidemiology\nDO  - 10.1000/oe.${i}\nAB  - ${abstract}\nER  - \n`).join("");
    const parsed = parseReferenceFile("library.ris", ris);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(JSON.stringify(parsed.items).length).toBeGreaterThan(1024 * 1024); // too big for one call
    const parts = chunkForUpload(parsed.items);
    expect(parts.flat()).toEqual(parsed.items);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(100);
      expect(JSON.stringify(p).length).toBeLessThan(1024 * 1024);
    }
  });

  it("also splits by size when items are large", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ i, text: "x".repeat(300_000) }));
    const parts = chunkForUpload(items);
    expect(parts.flat()).toEqual(items);
    expect(parts.every((p) => p.length <= 2)).toBe(true);
  });

  it("adds up the counts of every part", async () => {
    const send = vi.fn(async (part: number[]) => ({ saved: part.length - 1, skipped: 1, invalid: 0, collections: part[0] === 0 ? 2 : 0 }));
    const r = await sendInBatches(Array.from({ length: 250 }, (_, i) => i), send);
    expect(send).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ totals: { saved: 247, skipped: 3, invalid: 0, collections: 2 }, sent: 250 });
  });

  it("counts skipped and failed lists as numbers", async () => {
    const r = await sendInBatches([1, 2, 3], async (part) => ({ saved: 1, skipped: part.slice(1), failed: [] as number[] }));
    expect(r.totals).toEqual({ saved: 1, skipped: 2, failed: 0 });
  });

  it("stops at the first error and keeps what earlier parts saved", async () => {
    let n = 0;
    const r = await sendInBatches(Array.from({ length: 300 }, (_, i) => i), async (part) => (++n === 2 ? { saved: 0, error: "Storage is full." } : { saved: part.length }));
    expect(r).toEqual({ totals: { saved: 100 }, sent: 100, error: "Storage is full." });
  });

  it("turns a thrown call (a lost connection) into an error rather than leaving the caller waiting", async () => {
    const r = await sendInBatches([1, 2], async () => { throw new Error("fetch failed"); });
    expect(r.error).toMatch(/connection/);
    expect(r.sent).toBe(0);
  });
});
