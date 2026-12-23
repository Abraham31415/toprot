// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { buildExtensions } from "../extensions";
import { listChanges, resolveChanges } from "../track-changes";
import { countWords, validateDoc } from "@/lib/writing/doc";
import { renderBody } from "@/lib/writing/html";

const ME = { id: "11111111-1111-4111-8111-111111111111", name: "Ann Lee" };
const OTHER = { id: "22222222-2222-4222-8222-222222222222", name: "Ben Okello" };

function make(text = "The sample was small.") {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const editor = new Editor({ element: el, extensions: buildExtensions(""), content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });
  return editor;
}
const suggest = (e: Editor, who = ME) => { e.storage.trackChanges.enabled = true; e.storage.trackChanges.author = who; };
const plain = (e: Editor) => e.state.doc.textContent;

describe("Suggest edits (track changes)", () => {
  it("keeps typed words as a suggested insertion with who and when", () => {
    const e = make(); suggest(e);
    e.commands.insertContentAt(15, " very");
    expect(plain(e)).toBe("The sample was very small.");
    const [c] = listChanges(e.state.doc);
    expect(c).toMatchObject({ kind: "insertion", text: " very", by: ME.id, name: "Ann Lee" });
    expect(c.at).toMatch(/^\d{4}-/);
  });

  it("keeps deleted words, struck through, and Backspace moves the cursor before them", () => {
    const e = make(); suggest(e);
    e.commands.setTextSelection(15); // after "was"
    e.commands.deleteRange({ from: 11, to: 15 }); // "was "? delete " was"
    expect(plain(e)).toBe("The sample was small.");
    const [c] = listChanges(e.state.doc);
    expect(c).toMatchObject({ kind: "deletion", text: " was", by: ME.id });
    expect(e.state.selection.from).toBe(11);
  });

  it("replacing a word shows the old word deleted and the new one added", () => {
    const e = make(); suggest(e);
    e.chain().setTextSelection({ from: 16, to: 21 }).insertContent("large").run();
    const kinds = listChanges(e.state.doc).map((c) => [c.kind, c.text]);
    expect(kinds).toEqual([["deletion", "small"], ["insertion", "large"]]);
  });

  it("deleting your own suggestion simply removes it, but another person's stays as a deletion", () => {
    const e = make(); suggest(e);
    e.commands.insertContentAt(15, " very");
    e.commands.deleteRange({ from: 15, to: 20 });
    expect(plain(e)).toBe("The sample was small.");
    expect(listChanges(e.state.doc)).toEqual([]);
    e.commands.insertContentAt(15, " very");
    suggest(e, OTHER);
    e.commands.deleteRange({ from: 15, to: 20 });
    expect(listChanges(e.state.doc).map((c) => c.kind)).toEqual(["deletion"]);
  });

  it("tracks nothing while Suggest edits is off", () => {
    const e = make();
    e.commands.insertContentAt(15, " very");
    expect(listChanges(e.state.doc)).toEqual([]);
  });

  it("accepts and rejects one change or all of them", () => {
    const e = make(); suggest(e);
    e.chain().setTextSelection({ from: 16, to: 21 }).insertContent("large").run();
    e.storage.trackChanges.enabled = false;
    const [del] = listChanges(e.state.doc);
    e.view.dispatch(resolveChanges(e.state, "reject", del));
    expect(plain(e)).toBe("The sample was smalllarge.");
    e.view.dispatch(resolveChanges(e.state, "reject"));
    expect(plain(e)).toBe("The sample was small.");
    expect(listChanges(e.state.doc)).toEqual([]);
    suggest(e);
    e.chain().setTextSelection({ from: 16, to: 21 }).insertContent("large").run();
    e.view.dispatch(resolveChanges(e.state, "accept"));
    expect(plain(e)).toBe("The sample was large.");
    expect(listChanges(e.state.doc)).toEqual([]);
  });

  it("saves the changes, counts words as if accepted, and prints them as insertions and deletions", () => {
    const e = make(); suggest(e);
    e.chain().setTextSelection({ from: 16, to: 21 }).insertContent("large").run();
    const doc = validateDoc(e.getJSON(), null);
    const marks = JSON.stringify(doc);
    expect(marks).toContain('"type":"deletion"');
    expect(marks).toContain(`"by":"${ME.id}"`);
    expect(countWords(doc)).toBe(4);
    const html = renderBody(doc, null, { title: "T" } as never);
    expect(html).toContain("<del>small</del>");
    expect(html).toContain("<ins>large</ins>");
  });
});
