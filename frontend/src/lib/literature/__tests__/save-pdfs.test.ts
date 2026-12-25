import { describe, expect, it, vi } from "vitest";
import { pdfSummaryText, saveFreePdfs, type PdfOutcome } from "../save-pdfs";

describe("saveFreePdfs", () => {
  it("looks up only papers with a DOI that are not in the library yet, once each", async () => {
    const save = vi.fn(async (doi: string): Promise<PdfOutcome> => ({ ok: true, id: `pdf-${doi}` }));
    const r = await saveFreePdfs([
      { doi: "10.1000/A", referenceId: "r1", inLibrary: false },
      { doi: "https://doi.org/10.1000/a", referenceId: "r1", inLibrary: false },
      { doi: "10.1000/b", referenceId: "r2", inLibrary: true },
      { doi: null, referenceId: "r3", inLibrary: false },
    ], save);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("10.1000/a", "r1");
    expect(r).toMatchObject({ saved: 1, inLibrary: 1, noFreeCopy: 1, failed: 0, notTried: 0, limit: null, ids: { "10.1000/a": "pdf-10.1000/a" } });
  });
  it("stops at a full library and counts the rest as not tried", async () => {
    const answers: PdfOutcome[] = [
      { ok: true, id: "p1" },
      { ok: false, error: "No free copy of this paper was found.", noCopy: true },
      { ok: false, error: "Your library holds its maximum of 100 PDFs. Delete some to add more.", limit: true },
    ];
    const save = vi.fn(async () => answers.shift() ?? { ok: true as const, id: "never" });
    const progress = vi.fn();
    const r = await saveFreePdfs(["1", "2", "3", "4", "5"].map((n) => ({ doi: `10.1000/${n}`, referenceId: n, inLibrary: false })), save, progress);
    expect(save).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ saved: 1, noFreeCopy: 1, notTried: 3, limit: expect.stringMatching(/maximum of 100 PDFs/) });
    expect(progress).toHaveBeenLastCalledWith(3, 5);
    expect(pdfSummaryText(r)).toBe("1 free PDF saved to your library, 1 had no free PDF, 3 not tried because your library is full. Your library holds its maximum of 100 PDFs. Delete some to add more.");
  });
  it("counts a PDF already in the library and a download failure, and keeps going", async () => {
    const answers: PdfOutcome[] = [{ ok: false, error: "You already have this file", duplicateOf: "old" }, { ok: false, error: "The PDF could not be downloaded." }];
    const save = vi.fn(async (doi: string, ref: string | null) => { void doi; void ref; return answers.shift()!; });
    const r = await saveFreePdfs([{ doi: "10.1000/x", referenceId: null, inLibrary: false }, { doi: "10.1000/y", referenceId: null, inLibrary: false }, { doi: "10.1000/z", referenceId: null, inLibrary: false }], async (d, ref) => {
      if (d === "10.1000/z") throw new Error("network");
      return save(d, ref);
    });
    expect(r).toMatchObject({ saved: 0, inLibrary: 1, failed: 2, ids: { "10.1000/x": "old" } });
    expect(pdfSummaryText(r)).toBe("0 free PDFs saved to your library, 1 already there, 2 could not be downloaded.");
  });
});
