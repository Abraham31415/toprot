import { describe, expect, it } from "vitest";
import { formatBytes, FREE_LIMITS, limitsLine, parseLimits, refusalMessage, uploadVerdict } from "../limits";

const MB = 1048576;
describe("PDF library limits", () => {
  it("reads the database's limits, falling back to Free and never above the 50 MB ceiling", () => {
    expect(parseLimits({ plan: "pro", scope: "user", max_documents: 1000, max_storage_bytes: "2147483648", max_file_bytes: 52428800, documents: 3, bytes: 5 * MB }))
      .toEqual({ plan: "pro", scope: "user", maxDocuments: 1000, maxStorageBytes: 2147483648, maxFileBytes: 50 * MB, documents: 3, bytes: 5 * MB });
    expect(parseLimits(null)).toEqual(FREE_LIMITS);
    expect(parseLimits({ max_file_bytes: 900 * MB }).maxFileBytes).toBe(50 * MB);
  });
  it("formats sizes", () => {
    expect([formatBytes(1500), formatBytes(2.34 * MB), formatBytes(250 * MB), formatBytes(2048 * MB), formatBytes(1.5 * 1024 * MB), formatBytes(20480 * MB)])
      .toEqual(["1 KB", "2.3 MB", "250 MB", "2 GB", "1.5 GB", "20 GB"]);
  });
  it("describes the allowance, saying when a team shares it", () => {
    expect(limitsLine(FREE_LIMITS)).toBe("Library limit: 100 PDFs and 250 MB.");
    expect(limitsLine({ ...FREE_LIMITS, scope: "team", maxDocuments: 5000, maxStorageBytes: 20480 * MB })).toBe("Team library: 5,000 PDFs and 20 GB, shared by the team's members.");
  });
  it("says why a file cannot be added", () => {
    expect(uploadVerdict(FREE_LIMITS, 21 * MB)).toBe("Over the 20 MB limit per PDF on your plan (21 MB).");
    expect(uploadVerdict({ ...FREE_LIMITS, documents: 100 }, MB)).toMatch(/maximum of 100 PDFs/);
    expect(uploadVerdict({ ...FREE_LIMITS, bytes: 249 * MB }, 2 * MB)).toMatch(/250 MB of storage/);
    expect(uploadVerdict({ ...FREE_LIMITS, scope: "team", bytes: 249 * MB }, 2 * MB)).toMatch(/your team library's/);
    expect(uploadVerdict(FREE_LIMITS, 2 * MB)).toBeNull();
  });
  it("turns the database's refusals into the same messages", () => {
    expect(refusalMessage(FREE_LIMITS, "pdf_file_too_large", 21 * MB)).toMatch(/20 MB limit per PDF/);
    expect(refusalMessage(FREE_LIMITS, "pdf_library_full", MB)).toMatch(/100 PDFs/);
    expect(refusalMessage(FREE_LIMITS, "pdf_quota_exceeded", MB)).toMatch(/250 MB of storage/);
    expect(refusalMessage(FREE_LIMITS, "something else", MB)).toBeNull();
  });
});
