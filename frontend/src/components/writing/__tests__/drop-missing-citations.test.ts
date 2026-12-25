// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { buildExtensions } from "../extensions";
import { listChanges, SKIP_TRACKING } from "../track-changes";
import { dropMissingCitations, type Doc } from "@/lib/writing/doc";

const ME = { id: "11111111-1111-4111-8111-111111111111", name: "Ann Lee" };
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", GONE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("'Remove those citations' in Suggest edits mode", () => {
  it("does not turn the whole manuscript into a suggested deletion and insertion", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const e = new Editor({ element: el, extensions: buildExtensions(""), content: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "First paragraph " }, { type: "citation", attrs: { items: [{ id: GONE }] } }] },
      { type: "paragraph", content: [{ type: "text", text: "Second paragraph " }, { type: "citation", attrs: { items: [{ id: A }] } }] },
    ] } });
    e.storage.trackChanges.enabled = true;
    e.storage.trackChanges.author = ME;
    // The same call as dropMissing() in manuscript-editor.tsx.
    const r = dropMissingCitations(e.getJSON() as Doc, new Set([A]));
    e.chain().setMeta(SKIP_TRACKING, true).setContent(r.doc, { emitUpdate: true }).run();
    expect(r.removed).toBe(1);
    expect(e.state.doc.textContent).toBe("First paragraph Second paragraph ");
    expect(listChanges(e.state.doc)).toEqual([]);
    let citations = 0;
    e.state.doc.descendants((n) => { if (n.type.name === "citation") citations++; });
    expect(citations).toBe(1);
    e.destroy();
  });

  it("still removes a missing citation that is a suggested deletion, without new suggestions, and keeps others' marks", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const del = { type: "deletion", attrs: { by: ME.id, name: "Ann Lee", at: "2026-12-22T19:00:00.000Z" } };
    const e = new Editor({ element: el, extensions: buildExtensions(""), content: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "One " }, { type: "citation", attrs: { items: [{ id: GONE }] }, marks: [del] }] },
      { type: "paragraph", content: [{ type: "text", text: "Two " }, { type: "citation", attrs: { items: [{ id: A }] }, marks: [del] }] },
    ] } });
    e.storage.trackChanges.enabled = true;
    e.storage.trackChanges.author = ME;
    expect(listChanges(e.state.doc).map((c) => c.text)).toEqual(["[citation]", "[citation]"]);
    const r = dropMissingCitations(e.getJSON() as Doc, new Set([A]));
    e.chain().setMeta(SKIP_TRACKING, true).setContent(r.doc, { emitUpdate: true }).run();
    expect(r.removed).toBe(1);
    const left: string[][] = [];
    e.state.doc.descendants((n) => { if (n.type.name === "citation") left.push(n.marks.map((m) => m.type.name)); });
    expect(left).toEqual([["deletion"]]);
    expect(listChanges(e.state.doc).map((c) => [c.kind, c.text])).toEqual([["deletion", "[citation]"]]);
    e.destroy();
  });
});
