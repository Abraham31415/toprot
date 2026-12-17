// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { buildExtensions, insertCitationAt } from "../extensions";
import { validateDoc, countWords, type Doc } from "@/lib/writing/doc";
import { TEMPLATES, buildTemplateDoc } from "@/lib/writing/templates";

// The real editor schema (StarterKit, tables, citation, figure) must only ever produce documents the server accepts.

const MS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", IMG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const REF = "11111111-1111-4111-8111-111111111111";

function make(content?: unknown) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return new Editor({ element: el, extensions: buildExtensions(""), content: content as never });
}

describe("editor schema matches the stored document model", () => {
  it("loads every template and returns a document the server accepts", () => {
    for (const t of TEMPLATES) {
      const e = make(buildTemplateDoc(t.id));
      expect(() => validateDoc(e.getJSON(), MS), t.id).not.toThrow();
      e.destroy();
    }
  });

  it("loads every template started with protocol text and keeps the linked blocks", () => {
    const p = {
      version: 4, research_question: "Is COPD associated with cataract?", study_design: "cross-sectional", target_population: "adults with COPD",
      inclusion_criteria: ["Aged 40 or more"], calculated_sample_size: 196, statistical_methods: "logistic regression", ethical_approval_body: "SOMREC",
      objectives: [{ objective_type: "primary" as const, description: "To estimate prevalence" }],
    };
    for (const t of TEMPLATES) {
      const doc = buildTemplateDoc(t.id, p);
      const e = make(doc);
      const out = validateDoc(e.getJSON(), MS);
      const fields = (d: Doc) => (d.content ?? []).filter((n) => n.type === "protocolBlock").map((n) => n.attrs?.field);
      expect(fields(out), t.id).toEqual(fields(doc));
      e.destroy();
    }
  });

  it("round-trips formatting, lists, tables, a citation and a figure through the editor", () => {
    const e = make();
    e.commands.setContent({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Methods" }] },
        { type: "paragraph", content: [
          { type: "text", text: "Bold", marks: [{ type: "bold" }] }, { type: "text", text: " " },
          { type: "text", text: "sup", marks: [{ type: "superscript" }] }, { type: "text", text: " " },
          { type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://example.org" } }] },
          { type: "citation", attrs: { items: [{ id: REF, locator: "12" }] } },
        ] },
        { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }] },
        { type: "figure", attrs: { path: `${USER}/${MS}/${IMG}.png`, alt: "a", caption: "A figure", width: 10, height: 10 } },
      ],
    });
    e.chain().focus("end").insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run();
    const json = e.getJSON() as Doc;
    const clean = validateDoc(json, MS);
    expect(JSON.stringify(clean).includes('"citation"')).toBe(true);
    expect(JSON.stringify(clean).includes('"tableHeader"')).toBe(true);
    expect(JSON.stringify(clean).includes('"figure"')).toBe(true);
    expect(countWords(clean)).toBeGreaterThan(3);
    e.destroy();
  });

  it("produces valid documents for typical editing commands", () => {
    const e = make();
    e.chain().focus().insertContent("Hello world").selectAll().toggleBold().toggleItalic().toggleUnderline().toggleStrike().toggleSubscript().run();
    e.chain().focus().setHeading({ level: 3 }).run();
    e.chain().focus("end").insertContent([{ type: "paragraph", content: [{ type: "text", text: "quote" }] }]).toggleBlockquote().run();
    e.chain().focus("end").toggleBulletList().insertContent("item").run();
    e.chain().focus("end").setHorizontalRule().run();
    e.chain().focus("end").toggleCodeBlock().insertContent("x = 1").run();
    expect(() => validateDoc(e.getJSON(), MS)).not.toThrow();
    e.destroy();
  });

  it("has no hard-break or unknown-node surprises from pasted HTML", () => {
    const e = make();
    e.commands.setContent("<h1>Title</h1><p>Line one<br>line two <em>em</em> <script>alert(1)</script></p><ul><li>a</li></ul><table><tr><th>H</th></tr><tr><td>c</td></tr></table><img src=x onerror=alert(1)>");
    const json = e.getJSON() as Doc;
    expect(() => validateDoc(json, MS)).not.toThrow();
    expect(JSON.stringify(json)).not.toMatch(/script|onerror/);
    e.destroy();
  });

  it("can undo and redo", () => {
    const e = make();
    e.chain().focus().insertContent("first").run();
    e.commands.undo();
    expect(countWords(e.getJSON() as Doc)).toBe(0);
    e.commands.redo();
    expect(countWords(e.getJSON() as Doc)).toBe(1);
    e.destroy();
  });

  it("round-trips a protocol block, and Unlink-style replacement leaves ordinary text", async () => {
    const { protocolBlockNode } = await import("@/lib/writing/protocol-blocks");
    const node = protocolBlockNode("population", { version: 2, target_population: "adults", inclusion_criteria: ["Aged 50 or more"] })!;
    const e = make({ type: "doc", content: [node] });
    const out = validateDoc(e.getJSON(), MS);
    expect(out.content[0]).toEqual(node);
    const pm = e.state.doc.child(0);
    e.view.dispatch(e.state.tr.replaceWith(0, pm.nodeSize, pm.content));
    const types = validateDoc(e.getJSON(), MS).content.map((n) => n.type);
    expect(types.slice(0, 3)).toEqual(["paragraph", "paragraph", "bulletList"]);
    expect(types).not.toContain("protocolBlock");
    e.destroy();
  });

  it("opens the citation dialog when [@ is typed, removing the two characters", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    let opened = 0;
    const e = new Editor({ element: el, extensions: buildExtensions("", { onCite: () => { opened++; } }), content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Known " }] }] } });
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    // Typing goes through the view's text input handler, which is where input rules run.
    for (const ch of ["[", "@"]) {
      const { from, to } = e.state.selection;
      const handled = e.view.someProp("handleTextInput", (f) => f(e.view, from, to, ch, () => e.state.tr.insertText(ch, from, to)));
      if (!handled) e.view.dispatch(e.state.tr.insertText(ch, from, to));
    }
    await new Promise((r) => setTimeout(r, 5));
    expect(opened).toBe(1);
    expect(e.getText()).toBe("Known ");
    e.destroy();
  });
});

describe("typing @ opens the citation dialog", () => {
  function typing(start: string, onCite: (at?: number) => void) {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const e = new Editor({ element: el, extensions: buildExtensions("", { onCite }), content: { type: "doc", content: [{ type: "paragraph", content: start ? [{ type: "text", text: start }] : [] }] } });
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    const type = (text: string) => {
      for (const ch of text) {
        const { from, to } = e.state.selection;
        const handled = e.view.someProp("handleTextInput", (f) => f(e.view, from, to, ch, () => e.state.tr.insertText(ch, from, to)));
        if (!handled) e.view.dispatch(e.state.tr.insertText(ch, from, to));
      }
    };
    return { e, type };
  }
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it("after a space, at the start, or after a bracket: keeps the @ and reports where it is", async () => {
    for (const [start, text, at] of [["Known as ", "@", 10], ["", "@", 1], ["Known (", "@", 8]] as const) {
      const seen: (number | undefined)[] = [];
      const { e, type } = typing(start, (a) => seen.push(a));
      type(text);
      await tick();
      expect(seen, start).toEqual([at]);
      expect(e.getText()).toBe(`${start}@`);
      e.destroy();
    }
  });

  it("leaves an @ inside a word alone (email addresses)", async () => {
    const seen: (number | undefined)[] = [];
    const { e, type } = typing("Write to ann", (a) => seen.push(a));
    type("@example.org");
    await tick();
    expect(seen).toEqual([]);
    expect(e.getText()).toBe("Write to ann@example.org");
    e.destroy();
  });

  it("puts the chosen citation in place of the @, or at the cursor if the @ is gone", () => {
    const { e, type } = typing("Known as ", () => {});
    type("@");
    insertCitationAt(e, [{ id: REF }], 10);
    expect(e.getJSON().content?.[0].content).toEqual([{ type: "text", text: "Known as " }, { type: "citation", attrs: { items: [{ id: REF }] } }]);
    insertCitationAt(e, [{ id: REF }], 3);
    expect(e.getJSON().content?.[0].content?.filter((n) => n.type === "citation")).toHaveLength(2);
    expect(e.getText()).toBe("Known as ");
    e.destroy();
  });
});
