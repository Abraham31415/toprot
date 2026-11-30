import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildReadme, buildZip, safeSegment, uniquePaths, type PackageEntry } from "../build";

const e = (path: string, data: string | Uint8Array = "x", description = "d"): PackageEntry => ({ path, data, description });

describe("safeSegment", () => {
  it("removes path characters and spaces", () => {
    expect(safeSegment("../My study: v1?")).toBe("My_study_v1");
    expect(safeSegment("a/b\\c")).toBe("abc");
  });
  it("falls back and caps length", () => {
    expect(safeSegment("???", "file")).toBe("file");
    expect(safeSegment("a".repeat(200)).length).toBe(80);
  });
  it("never starts with a dot", () => { expect(safeSegment("..hidden")).toBe("hidden"); });
});

describe("uniquePaths", () => {
  it("keeps the first and numbers duplicates, case-insensitively", () => {
    const out = uniquePaths([e("a/x.docx"), e("a/X.docx"), e("a/x.docx"), e("a/y")]).map((x) => x.path);
    expect(out).toEqual(["a/x.docx", "a/X-2.docx", "a/x-3.docx", "a/y"]);
  });
  it("handles names without an extension", () => {
    expect(uniquePaths([e("LICENSE"), e("LICENSE")]).map((x) => x.path)).toEqual(["LICENSE", "LICENSE-2"]);
  });
});

describe("buildReadme", () => {
  it("lists every file and the notes", () => {
    const t = buildReadme({ studyTitle: "Study A", generatedAt: new Date("2026-11-29T10:00:00Z"), entries: [e("references/references.ris", "", "References (RIS)")], notes: ["No datasets included."] });
    expect(t).toContain("Study A");
    expect(t).toContain("2026-11-29");
    expect(t).toContain("- references/references.ris: References (RIS)");
    expect(t).toContain("- No datasets included.");
  });
});

describe("buildZip", () => {
  it("round-trips text and binary files and adds a README", () => {
    const bin = new Uint8Array([1, 2, 3, 250]);
    const zip = buildZip({ studyTitle: "S", entries: [e("a.txt", "héllo"), e("b.bin", bin)], now: new Date("2026-01-01") });
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(["README.txt", "a.txt", "b.bin"]);
    expect(strFromU8(files["a.txt"])).toBe("héllo");
    expect(Array.from(files["b.bin"])).toEqual([1, 2, 3, 250]);
    expect(strFromU8(files["README.txt"])).toContain("- a.txt: d");
  });
  it("does not lose a file whose name repeats", () => {
    const files = unzipSync(buildZip({ studyTitle: "S", entries: [e("a.txt", "1"), e("a.txt", "2")] }));
    expect(strFromU8(files["a.txt"])).toBe("1");
    expect(strFromU8(files["a-2.txt"])).toBe("2");
  });
});
