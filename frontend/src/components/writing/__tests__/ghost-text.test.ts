// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { buildExtensions } from "../extensions";
import { ghostKey, setGhost } from "../ghost-text";

// The grey suggestion is a decoration: it never enters the document unless Tab accepts it, and any edit or cursor move drops it.

const REF = "11111111-1111-4111-8111-111111111111";
let editor: Editor | null = null;

function make(onSuggest = () => {}) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  editor = new Editor({ element: el, extensions: buildExtensions("", { onSuggest }), content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "ROP is common." }] }] } });
  editor.commands.setTextSelection(15);
  return editor;
}
// A real keydown through the view's key handlers (Tiptap's keyboardShortcut command would drop plugin metadata).
const KEYS: Record<string, KeyboardEventInit> = { "Ctrl-Space": { key: " ", code: "Space", ctrlKey: true }, Tab: { key: "Tab", code: "Tab" }, Escape: { key: "Escape", code: "Escape" } };
const key = (e: Editor, k: string): boolean => {
  const ev = new KeyboardEvent("keydown", { ...KEYS[k], bubbles: true, cancelable: true });
  return e.view.someProp("handleKeyDown", (f) => f(e.view, ev)) ?? false;
};
const SHOWN = { pos: 15, loading: false as const, text: " In Kampala, 18 percent had ROP.", cites: 1, nodes: [
  { type: "text", text: " In Kampala, 18 percent had ROP " }, { type: "citation", attrs: { items: [{ id: REF }] } }, { type: "text", text: "." },
] };

afterEach(() => { editor?.destroy(); editor = null; });

describe("suggestion at the cursor", () => {
  it("asks for a suggestion on Ctrl+Space", () => {
    const onSuggest = vi.fn();
    const e = make(onSuggest);
    key(e, "Ctrl-Space");
    expect(onSuggest).toHaveBeenCalledTimes(1);
  });

  it("is drawn without changing the document, and Tab inserts it with its citation", () => {
    const e = make();
    const before = JSON.stringify(e.getJSON());
    setGhost(e.view, SHOWN);
    expect(JSON.stringify(e.getJSON())).toBe(before);
    expect(e.view.dom.textContent).toContain("In Kampala, 18 percent had ROP.");
    key(e, "Tab");
    expect(ghostKey.getState(e.state)).toBeNull();
    expect(e.getJSON().content?.[0].content).toEqual([
      { type: "text", text: "ROP is common. In Kampala, 18 percent had ROP " },
      { type: "citation", attrs: { items: [{ id: REF }] } },
      { type: "text", text: "." },
    ]);
  });

  it("is dropped by Esc, by typing and by moving the cursor", () => {
    const e = make();
    setGhost(e.view, SHOWN);
    key(e, "Escape");
    expect(ghostKey.getState(e.state)).toBeNull();
    setGhost(e.view, SHOWN);
    e.commands.insertContent("x");
    expect(ghostKey.getState(e.state)).toBeNull();
    e.commands.setTextSelection(15);
    setGhost(e.view, SHOWN);
    e.commands.setTextSelection(3);
    expect(ghostKey.getState(e.state)).toBeNull();
    expect(e.getText()).toBe("ROP is common.x");
  });

  it("leaves Tab and Esc alone when there is no suggestion, and swallows Tab while one is loading", () => {
    const e = make();
    expect(key(e, "Escape")).toBe(false);
    setGhost(e.view, { pos: 15, loading: true });
    expect(key(e, "Tab")).toBe(true);
    expect(e.getText()).toBe("ROP is common.");
  });

  it("can be accepted or dismissed with buttons on a touch screen", () => {
    const e = make();
    setGhost(e.view, SHOWN);
    const buttons = [...e.view.dom.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Accept with citation", "Dismiss"]);
    buttons[1].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(ghostKey.getState(e.state)).toBeNull();
    expect(e.getText()).toBe("ROP is common.");
    setGhost(e.view, { ...SHOWN, cites: 0 });
    const accept = e.view.dom.querySelector("button")!;
    expect(accept.textContent).toBe("Accept");
    accept.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(ghostKey.getState(e.state)).toBeNull();
    expect(e.getText()).toBe("ROP is common. In Kampala, 18 percent had ROP .");
  });

  it("shows no buttons while loading", () => {
    const e = make();
    setGhost(e.view, { pos: 15, loading: true });
    expect(e.view.dom.querySelectorAll("button")).toHaveLength(0);
  });
});
