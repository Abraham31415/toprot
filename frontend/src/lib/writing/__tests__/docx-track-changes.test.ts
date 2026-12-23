import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { strFromU8, unzipSync } from "fflate";
import { buildDocx } from "../docx";
import type { Doc } from "../doc";

// Suggested edits go to Word as real tracked changes (w:ins and w:del), with who made them.
describe("Word download with suggested edits", () => {
  it("writes insertions and deletions as tracked changes", async () => {
    const at = "2026-12-22T19:00:00.000Z";
    const doc: Doc = { type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "The sample was " },
      { type: "text", text: "small", marks: [{ type: "deletion", attrs: { by: null, name: "Ann Lee", at } }] },
      { type: "text", text: "large", marks: [{ type: "insertion", attrs: { by: null, name: "Ben Okello", at } }] },
      { type: "text", text: "." },
    ] }] };
    const bytes = new Uint8Array(await Packer.toBuffer(await buildDocx(doc, null, { title: "T" })));
    const xml = strFromU8(unzipSync(bytes)["word/document.xml"]);
    expect(xml).toMatch(/<w:del [^>]*w:author="Ann Lee"/);
    expect(xml).toContain("<w:delText");
    expect(xml).toMatch(/<w:ins [^>]*w:author="Ben Okello"/);
    expect(xml).toContain(">large<");
  });
});
