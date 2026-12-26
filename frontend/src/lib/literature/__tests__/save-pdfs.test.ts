import { describe, expect, it, vi } from "vitest";
import { createPdfQueue, pdfSummaryText, saveFreePdfs, type PdfOutcome, type PdfQueueState } from "../save-pdfs";

const ok = (id: string): PdfOutcome => ({ ok: true, id });

describe("saveFreePdfs", () => {
  it("looks up only papers with a DOI that are not in the library yet, once each, filed under their project", async () => {
    const save = vi.fn(async (doi: string): Promise<PdfOutcome> => ok(`pdf-${doi}`));
    const r = await saveFreePdfs([
      { doi: "10.1000/A", referenceId: "r1", inLibrary: false, studyId: "s1" },
      { doi: "https://doi.org/10.1000/a", referenceId: "r1", inLibrary: false, studyId: "s1" },
      { doi: "10.1000/b", referenceId: "r2", inLibrary: true },
      { doi: null, referenceId: "r3", inLibrary: false },
    ], save);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("10.1000/a", "r1", "s1");
    expect(r).toMatchObject({ saved: 1, inLibrary: 1, noFreeCopy: 1, failed: 0, notTried: 0, limit: null, ids: { "10.1000/a": "pdf-10.1000/a" } });
  });
  it("stops at a full library and counts the rest as not tried", async () => {
    const answers: PdfOutcome[] = [
      ok("p1"),
      { ok: false, error: "No free copy of this paper was found.", noCopy: true },
      { ok: false, error: "Your library holds its maximum of 100 PDFs. Delete some to add more.", limit: true },
    ];
    const save = vi.fn(async () => answers.shift() ?? ok("never"));
    const r = await saveFreePdfs(["1", "2", "3", "4", "5"].map((n) => ({ doi: `10.1000/${n}`, referenceId: n, inLibrary: false })), save, undefined, { concurrency: 1 });
    expect(save).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ saved: 1, noFreeCopy: 1, notTried: 3, limit: expect.stringMatching(/maximum of 100 PDFs/) });
    expect(pdfSummaryText(r)).toBe("1 free PDF saved to your library, 1 had no free PDF, 3 not tried because your library is full. Your library holds its maximum of 100 PDFs. Delete some to add more.");
  });
  it("counts a PDF already in the library and a download failure, and keeps going", async () => {
    const save = vi.fn(async (doi: string): Promise<PdfOutcome> => {
      if (doi === "10.1000/x") return { ok: false, error: "You already have this file", duplicateOf: "old" };
      if (doi === "10.1000/y") return { ok: false, error: "The PDF could not be downloaded." };
      throw new Error("network");
    });
    const r = await saveFreePdfs(["x", "y", "z"].map((k) => ({ doi: `10.1000/${k}`, referenceId: null, inLibrary: false })), save);
    expect(r).toMatchObject({ saved: 0, inLibrary: 1, failed: 2, ids: { "10.1000/x": "old" } });
    expect(pdfSummaryText(r)).toBe("0 free PDFs saved to your library, 1 already there, 2 could not be downloaded.");
  });
  it("skips a paper that takes too long, so the rest still go", async () => {
    const save = vi.fn((doi: string) => (doi === "10.1000/hang" ? new Promise<PdfOutcome>(() => {}) : Promise.resolve(ok(doi))));
    const r = await saveFreePdfs(["hang", "b", "c"].map((k) => ({ doi: `10.1000/${k}`, referenceId: null, inLibrary: false })), save, undefined, { concurrency: 1, timeoutMs: 20 });
    expect(r).toMatchObject({ saved: 2, failed: 1 });
  });
});

describe("createPdfQueue", () => {
  it("reports progress, takes more papers while running, and can be stopped", async () => {
    const pending: ((o: PdfOutcome) => void)[] = [];
    const save = vi.fn(() => new Promise<PdfOutcome>((resolve) => pending.push(resolve)));
    const states: PdfQueueState[] = [];
    const q = createPdfQueue(save, (s) => states.push(s), { concurrency: 2 });
    const done = q.add(["1", "2", "3"].map((n) => ({ doi: `10.1000/${n}`, referenceId: n, inLibrary: false })));
    expect(save).toHaveBeenCalledTimes(2);
    expect(states.at(-1)).toMatchObject({ running: true, done: 0, total: 3 });
    void q.add([{ doi: "10.1000/4", referenceId: "4", inLibrary: false }, { doi: "10.1000/1", referenceId: "1", inLibrary: false }]);
    expect(states.at(-1)).toMatchObject({ total: 4 });
    pending.shift()!(ok("p1"));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    q.stop();
    pending.shift()!(ok("p2"));
    pending.shift()!(ok("p3"));
    await done;
    const last = states.at(-1)!;
    expect(last).toMatchObject({ running: false, stopped: true, done: 4, total: 4 });
    expect(last.summary).toMatchObject({ saved: 3, notTried: 1 });
    expect(pdfSummaryText(last.summary, true)).toMatch(/1 not tried because you stopped/);
    expect(q.running).toBe(false);
  });
});
