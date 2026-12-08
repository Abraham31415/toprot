// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { buildExtensions } from "@/components/writing/extensions";
import { locateThreads, setCommentState, commentKey } from "@/components/writing/comment-highlights";
import { anchorFor, buildTextIndex, charRange, docRange, findAnchor, isAnchor } from "../anchors";

const REF = "11111111-1111-4111-8111-111111111111";

function make() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return new Editor({
    element: el, extensions: buildExtensions(""),
    content: { type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Results" }] },
      { type: "paragraph", content: [{ type: "text", text: "In Kampala the prevalence was 12% among adults" }, { type: "citation", attrs: { items: [{ id: REF }] } }, { type: "text", text: ". In Gulu the prevalence was 12% among children." }] },
    ] },
  });
}
const posOf = (e: Editor, needle: string, nth = 0) => {
  const idx = buildTextIndex(e.state.doc as never);
  let at = -1;
  for (let i = 0; i <= nth; i++) at = idx.text.indexOf(needle, at + 1);
  return docRange(idx, [at, at + needle.length])!;
};

describe("comment anchors", () => {
  it("quote the selected words with context, skipping citations", () => {
    const e = make();
    const [from, to] = posOf(e, "the prevalence was 12%", 1);
    const idx = buildTextIndex(e.state.doc as never);
    const a = anchorFor(idx, ...charRange(idx, from, to)!)!;
    expect(a.exact).toBe("the prevalence was 12%");
    expect(a.prefix!.endsWith("In Gulu ")).toBe(true);
    expect(a.suffix!.startsWith(" among children")).toBe(true);
    expect(isAnchor(a)).toBe(true);
    e.destroy();
  });

  it("find the right occurrence by its context, and follow it after edits elsewhere", () => {
    const e = make();
    const [from, to] = posOf(e, "the prevalence was 12%", 1);
    const idx = buildTextIndex(e.state.doc as never);
    const a = anchorFor(idx, ...charRange(idx, from, to)!)!;
    e.commands.insertContentAt(1, "Main ");
    const where = locateThreads(e.state.doc, [{ id: "t", anchor: a }]).get("t")!;
    expect(e.state.doc.textBetween(where[0], where[1])).toBe("the prevalence was 12%");
    const [second] = posOf(e, "the prevalence was 12%", 1);
    expect(where[0]).toBe(second);
    e.destroy();
  });

  it("report a passage whose words were changed as not found, and ignore whitespace differences", () => {
    const idx = { text: "alpha  beta\ngamma", pos: [...Array(17).keys()] };
    expect(findAnchor(idx, { exact: "beta gamma" })).toEqual([7, 17]);
    expect(findAnchor(idx, { exact: "delta" })).toBeNull();
    expect(anchorFor(idx, 5, 7)).toBeNull();
  });

  it("highlight open threads in the editor, and resolved ones only while they are selected", () => {
    const e = make();
    const idx = buildTextIndex(e.state.doc as never);
    const [f, t] = posOf(e, "Kampala");
    const a = anchorFor(idx, ...charRange(idx, f, t)!)!;
    setCommentState(e.view, { threads: [{ id: "open1", anchor: a, resolved: false }, { id: "done1", anchor: { exact: "Gulu" }, resolved: true }] });
    let deco = commentKey.getState(e.state)!.deco.find();
    expect(deco).toHaveLength(1);
    expect(e.view.dom.querySelector('[data-thread-id="open1"]')?.textContent).toBe("Kampala");
    setCommentState(e.view, { active: "done1" });
    deco = commentKey.getState(e.state)!.deco.find();
    expect(deco).toHaveLength(2);
    expect(e.view.dom.querySelector(".comment-anchor-active")?.textContent).toBe("Gulu");
    expect(e.getJSON().content![1].content![0].marks).toBeUndefined(); // the manuscript itself is untouched
    e.destroy();
  });

  it("accept only well-formed anchors", () => {
    expect(isAnchor({ exact: "x" })).toBe(true);
    for (const bad of [null, [], { exact: "" }, { exact: "x", other: 1 }, { exact: "x".repeat(1001) }, { exact: "x", prefix: 3 }]) expect(isAnchor(bad)).toBe(false);
  });
});
