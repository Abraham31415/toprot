import { describe, expect, it } from "vitest";
import { acceptedExtensions, extensionAllowed, googleDownload, isOneDriveId, oneDriveEntries, oneDriveListUrl, oneDriveSearchUrl } from "../files";
import { docMime, extOf, formatSize } from "../documents";

describe("Google Drive files", () => {
  it("download ordinary files and export Google's own documents", () => {
    expect(googleDownload({ id: "abc", name: "data.csv", mimeType: "text/csv" })).toEqual({ url: "https://www.googleapis.com/drive/v3/files/abc?alt=media", name: "data.csv", mime: "text/csv" });
    const doc = googleDownload({ id: "d1", name: "Protocol draft", mimeType: "application/vnd.google-apps.document" });
    expect(doc.name).toBe("Protocol draft.docx");
    expect(doc.url).toContain("/files/d1/export?mimeType=application%2Fvnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(googleDownload({ id: "s1", name: "Data", mimeType: "application/vnd.google-apps.spreadsheet" }).name).toBe("Data.xlsx");
  });
});

describe("file types", () => {
  it("follow the place's accept list", () => {
    const exts = acceptedExtensions(".ris,.bib,application/pdf");
    expect(exts).toEqual(["ris", "bib"]);
    expect(extensionAllowed("refs.RIS", exts)).toBe(true);
    expect(extensionAllowed("refs.docx", exts)).toBe(false);
    expect(acceptedExtensions(undefined)).toBeNull();
    expect(extensionAllowed("anything.xyz", null)).toBe(true);
  });
  it("decide what a project document may be", () => {
    expect(docMime("Approval letter.PDF")).toBe("application/pdf");
    expect(docMime("tool.xlsx")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(docMime("virus.exe")).toBeNull();
    expect(extOf("no-extension")).toBe("");
    expect(formatSize(1536)).toBe("2 KB");
    expect(formatSize(3 * 1048576)).toBe("3.0 MB");
  });
});

describe("OneDrive", () => {
  it("lists folders first, then files, leaving out notebooks and shortcuts", () => {
    const rows = oneDriveEntries([
      { id: "f2", name: "b.pdf", size: 10, file: { mimeType: "application/pdf" } },
      { id: "d1", name: "Zeta", folder: {} },
      { id: "n1", name: "Notes", package: { type: "oneNote" }, folder: {} },
      { id: "r1", name: "Shared", remoteItem: {}, folder: {} },
      { id: "f1", name: "a.csv", size: 5, file: {} },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["d1", "f1", "f2"]);
    expect(rows[1]).toMatchObject({ folder: false, mime: null, size: 5 });
  });
  it("builds safe request addresses", () => {
    expect(oneDriveListUrl(null)).toMatch(/^https:\/\/graph\.microsoft\.com\/v1\.0\/me\/drive\/root\/children\?/);
    expect(oneDriveListUrl("ABC!123")).toContain("/me/drive/items/ABC!123/children");
    expect(decodeURIComponent(oneDriveSearchUrl("o'brien"))).toContain("q='o''brien'");
    expect(isOneDriveId("ABC!123")).toBe(true);
    expect(isOneDriveId("../etc")).toBe(false);
  });
});
