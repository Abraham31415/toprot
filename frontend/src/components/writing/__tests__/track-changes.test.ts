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

  describe("citations", () => {
    const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    // "Old claim " (1-11), a citation (11-12), " stays." (12-19).
    const withCitation = () => {
      const el = document.createElement("div");
      document.body.appendChild(el);
      return new Editor({ element: el, extensions: buildExtensions(""), content: { type: "doc", content: [{ type: "paragraph", content: [
        { type: "text", text: "Old claim " }, { type: "citation", attrs: { items: [{ id: A }] } }, { type: "text", text: " stays." },
      ] }] } });
    };
    const citations = (e: Editor) => {
      const out: { id: string; marks: string[] }[] = [];
      e.state.doc.descendants((n) => { if (n.type.name === "citation") out.push({ id: n.attrs.items[0].id, marks: n.marks.map((m) => m.type.name) }); });
      return out;
    };

    it("deleting a sentence with a citation marks the citation too, so Accept all leaves no orphan citation", () => {
      const e = withCitation(); suggest(e);
      e.commands.deleteRange({ from: 1, to: 12 });
      expect(citations(e)).toEqual([{ id: A, marks: ["deletion"] }]);
      expect(listChanges(e.state.doc)).toMatchObject([{ kind: "deletion", text: "Old claim [citation]", by: ME.id }]);
      e.storage.trackChanges.enabled = false;
      e.view.dispatch(resolveChanges(e.state, "accept"));
      expect(citations(e)).toEqual([]);
      expect(plain(e)).toBe(" stays.");
    });

    it("deleting only a citation keeps it as a suggested deletion that can be rejected", () => {
      const e = withCitation(); suggest(e);
      e.commands.deleteRange({ from: 11, to: 12 });
      expect(citations(e)).toEqual([{ id: A, marks: ["deletion"] }]);
      expect(listChanges(e.state.doc)).toMatchObject([{ kind: "deletion", text: "[citation]" }]);
      e.view.dispatch(resolveChanges(e.state, "reject"));
      expect(citations(e)).toEqual([{ id: A, marks: [] }]);
      expect(listChanges(e.state.doc)).toEqual([]);
    });

    it("lists an added citation as an insertion; rejecting removes it, and deleting your own simply takes it away", () => {
      const e = withCitation(); suggest(e);
      e.commands.insertContentAt(19, { type: "citation", attrs: { items: [{ id: B }] } });
      expect(listChanges(e.state.doc)).toMatchObject([{ kind: "insertion", text: "[citation]", by: ME.id }]);
      const [ins] = listChanges(e.state.doc);
      e.view.dispatch(resolveChanges(e.state, "reject", ins));
      expect(citations(e).map((c) => c.id)).toEqual([A]);
      e.commands.insertContentAt(19, { type: "citation", attrs: { items: [{ id: B }] } });
      e.commands.deleteRange({ from: 19, to: 20 });
      expect(citations(e).map((c) => c.id)).toEqual([A]);
      expect(listChanges(e.state.doc)).toEqual([]);
    });

    it("saves a suggested citation's mark and prints it struck through like deleted text", () => {
      const e = withCitation(); suggest(e);
      e.commands.deleteRange({ from: 11, to: 12 });
      const doc = validateDoc(e.getJSON(), null);
      const cite = doc.content[0].content!.find((n) => n.type === "citation")!;
      expect(cite.marks).toMatchObject([{ type: "deletion", attrs: { by: ME.id, name: "Ann Lee" } }]);
      // Other formatting on a citation is still dropped.
      const bold = validateDoc({ type: "doc", content: [{ type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: A }] }, marks: [{ type: "bold" }] }] }] }, null);
      expect(bold.content[0].content![0].marks).toBeUndefined();
      const html = renderBody(doc, { labels: ["(Smith 2020)"], kind: "in-text", bibliographyHtml: [], bibliographyText: [], missing: [] } as never, { title: "T" });
      expect(html).toContain('<del><span class="cite">(Smith 2020)</span></del>');
      const notes = renderBody(doc, { labels: ["Smith, 2020."], kind: "note", bibliographyHtml: [], bibliographyText: [], missing: [] } as never, { title: "T" });
      expect(notes).toContain('<del><sup class="fn">1</sup></del>');
      expect(notes).toContain("<li><del>Smith, 2020.</del></li>");
    });
  });
});
