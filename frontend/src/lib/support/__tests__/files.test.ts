import { describe, expect, it } from "vitest";
import { cleanFileName, contentMatchesType, sha256Hex, typeForName } from "@/lib/support/files";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("files for emails", () => {
  it("keeps only the file name, without folders, control characters or quotes", () => {
    expect(cleanFileName("C:\\Users\\me\\ToProt-brochure.pdf")).toBe("ToProt-brochure.pdf");
    expect(cleanFileName("../../etc/a\u0000b\"c.pdf")).toBe("abc.pdf");
    expect(cleanFileName("  ")).toBeNull();
    expect(cleanFileName("..")).toBeNull();
    const long = cleanFileName(`${"x".repeat(200)}.pdf`)!;
    expect(long).toHaveLength(120);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("knows the kinds of file that can be attached", () => {
    expect(typeForName("Brochure.PDF")).toBe("application/pdf");
    expect(typeForName("a.docx")).toMatch(/wordprocessingml/);
    expect(typeForName("a.exe")).toBeNull();
    expect(typeForName("pdf")).toBeNull();
  });

  it("checks the first bytes against the type", () => {
    expect(contentMatchesType("application/pdf", bytes("%PDF-1.7"))).toBe(true);
    expect(contentMatchesType("application/pdf", bytes("MZ\u0090"))).toBe(false);
    expect(contentMatchesType("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(true);
    expect(contentMatchesType("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(contentMatchesType("image/webp", bytes("RIFF\u0000\u0000\u0000\u0000WEBPVP8"))).toBe(true);
    expect(contentMatchesType("text/csv", bytes("a,b\n1,2\n"))).toBe(true);
    expect(contentMatchesType("text/plain", new Uint8Array([0x61, 0, 0x62]))).toBe(false);
    expect(contentMatchesType(typeForName("a.xlsx")!, new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(contentMatchesType(typeForName("a.xlsx")!, bytes("%PDF-"))).toBe(false);
  });

  it("hashes with SHA-256", () => {
    expect(sha256Hex(bytes("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
