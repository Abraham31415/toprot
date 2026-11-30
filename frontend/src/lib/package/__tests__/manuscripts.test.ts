import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { collectManuscripts, sniffImage, type ManuscriptRow } from "../manuscripts";
import { loadStyleServer } from "@/lib/csl/load-server";
import type { CslItem } from "@/lib/refs/convert";
import type { Doc } from "@/lib/writing/doc";

const item: CslItem = { id: "r1", type: "article-journal", title: "Malaria in children", author: [{ family: "Okello", given: "Jane" }], issued: { "date-parts": [[2020]] }, "container-title": "Lancet" } as CslItem;
const doc = (ids: string[]): Doc => ({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Introduction" }] },
    { type: "paragraph", content: [{ type: "text", text: "Malaria remains common " }, { type: "citation", attrs: { items: ids.map((id) => ({ id })) } }, { type: "text", text: "." }] },
  ],
});
const ms = (over: Partial<ManuscriptRow> = {}): ManuscriptRow => ({ id: "m1", title: "Main paper", style_id: "apa", content: doc(["r1"]), ...over });
const wordText = (bytes: Uint8Array | string) => strFromU8(unzipSync(bytes as Uint8Array)["word/document.xml"]);

describe("manuscripts in the publication package", () => {
  it("builds a Word file per manuscript with citations in the saved style, using the bundled style files", async () => {
    const out = await collectManuscripts({ manuscripts: [ms()], items: [item], loadStyle: (id) => loadStyleServer(id, { fetch: (() => { throw new Error("no network"); }) as never }), loadFigure: async () => null });
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0].path).toBe("manuscripts/Main_paper.docx");
    expect(out.entries[0].description).toContain("APA");
    const xml = wordText(out.entries[0].data);
    expect(xml).toContain("Okello");
    expect(xml).toContain("2020");
    expect(xml).toContain("Malaria in children");
    expect(out.notes).toEqual([]);
  });

  it("switching the saved style changes the formatted citation", async () => {
    const apa = await collectManuscripts({ manuscripts: [ms()], items: [item], loadStyle: (id) => loadStyleServer(id), loadFigure: async () => null });
    const ieee = await collectManuscripts({ manuscripts: [ms({ style_id: "ieee" })], items: [item], loadStyle: (id) => loadStyleServer(id), loadFigure: async () => null });
    expect(wordText(apa.entries[0].data)).toContain("(Okello, 2020)");
    expect(wordText(ieee.entries[0].data)).toContain("[1]");
  });

  it("still exports the text when the style cannot be loaded, and says so", async () => {
    const out = await collectManuscripts({ manuscripts: [ms()], items: [item], loadStyle: async () => { throw new Error("down"); }, loadFigure: async () => null });
    expect(out.entries).toHaveLength(1);
    expect(wordText(out.entries[0].data)).toContain("Malaria remains common");
    expect(out.notes[0]).toMatch(/could not be loaded/);
  });

  it("notes citations to references that were deleted and never invents them", async () => {
    const out = await collectManuscripts({ manuscripts: [ms({ content: doc(["gone"]) })], items: [item], loadStyle: (id) => loadStyleServer(id), loadFigure: async () => null });
    expect(out.notes.join(" ")).toMatch(/no longer saved/);
    expect(wordText(out.entries[0].data)).not.toContain("Okello");
  });

  it("says when there are no manuscripts", async () => {
    const out = await collectManuscripts({ manuscripts: [], items: [], loadStyle: loadStyleServer, loadFigure: async () => null });
    expect(out.entries).toEqual([]);
    expect(out.notes).toEqual(["This study has no manuscripts."]);
  });

  it("recognises only real image bytes", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0]))).toBe("png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe("jpg");
    expect(sniffImage(new TextEncoder().encode("<svg></svg>"))).toBeNull();
  });
});
