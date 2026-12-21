import { describe, expect, it } from "vitest";
import { acceptedExtensions, extensionAllowed, googleDownload, googleMultipart, isOneDriveId, oneDriveEntries, oneDriveListUrl, oneDriveName, oneDriveSearchUrl, oneDriveSessionUrl, uploadRanges } from "../files";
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

describe("saving to the cloud", () => {
  it("sends Google the file's details, then its bytes", async () => {
    const body = googleMultipart({ name: "Protocol", parents: ["folder1"], mimeType: "application/vnd.google-apps.document" }, new Blob(["DOCX"], { type: "application/x-test" }), "b1");
    expect(body.type).toBe("multipart/related; boundary=b1");
    const text = await body.text();
    expect(text.startsWith("--b1\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{\"name\":\"Protocol\",\"parents\":[\"folder1\"]")).toBe(true);
    expect(text).toContain("Content-Type: application/x-test\r\n\r\nDOCX\r\n--b1--");
  });
  it("gives OneDrive a name it accepts, in the chosen folder", () => {
    expect(oneDriveName('Ch 1: "Intro"?.docx')).toBe("Ch 1_ _Intro__.docx");
    expect(oneDriveName(" .hidden. ")).toBe("hidden");
    expect(oneDriveName("///")).toBe("___");
    expect(oneDriveSessionUrl(null, "a b.csv")).toBe("https://graph.microsoft.com/v1.0/me/drive/root:/a%20b.csv:/createUploadSession");
    expect(oneDriveSessionUrl("F!1", "x.docx")).toBe("https://graph.microsoft.com/v1.0/me/drive/items/F!1:/x.docx:/createUploadSession");
  });
  it("splits an upload into pieces of 320 KiB multiples", () => {
    expect(uploadRanges(10)).toEqual([[0, 9]]);
    const r = uploadRanges(7_000_000);
    expect(r[0]).toEqual([0, 3_276_799]);
    expect(r.at(-1)![1]).toBe(6_999_999);
    expect(r.every(([a], i) => i === 0 || a === r[i - 1][1] + 1)).toBe(true);
    expect(uploadRanges(0)).toEqual([]);
  });
});
