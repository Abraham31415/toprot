// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { buildExtensions, citationIndexAt, CitationCtx, type CitationContext } from "../extensions";
import { formatManuscript } from "@/lib/writing/format";
import { toCslItem } from "@/lib/refs/convert";
import type { Ref } from "@/lib/refs/model";
import type { Locales } from "@/lib/csl/engine";
import type { Doc, DocNode } from "@/lib/writing/doc";

// Each citation in the editor shows its own formatted label, also when one paragraph holds several citations.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pub = path.resolve(__dirname, "../../../../public/csl");
const styleXml = (id: string) => readFileSync(path.join(pub, "styles", `${id}.csl`), "utf8");
const LOCALES: Locales = { "en-US": readFileSync(path.join(pub, "locales/locales-en-US.xml"), "utf8") };
const apa = { id: "apa", xml: styleXml("apa"), locales: LOCALES };
const vancouver = { id: "elsevier-vancouver", xml: styleXml("elsevier-vancouver"), locales: LOCALES };

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", C = "33333333-3333-4333-8333-333333333333";
const refs: Record<string, Ref> = {
  [A]: { type: "article-journal", title: "Vitamin A supplementation", authors: [{ family: "Smith", given: "J." }], journal: "The Lancet", year: 2020, volume: "12", pages: "45-67" },
  [B]: { type: "article-journal", title: "Malaria in pregnancy", authors: [{ family: "Jones", given: "B." }], journal: "BMJ", year: 2018, volume: "5", pages: "e1234" },
  [C]: { type: "article-journal", title: "Zinc and diarrhoea", authors: [{ family: "Adams", given: "A." }], journal: "Pediatrics", year: 2019, volume: "1", pages: "1-9" },
};
const items = Object.entries(refs).map(([id, r]) => toCslItem(r, id));

const t = (text: string): DocNode => ({ type: "text", text });
const p = (...c: DocNode[]): DocNode => ({ type: "paragraph", content: c });
const cite = (...ids: string[]): DocNode => ({ type: "citation", attrs: { items: ids.map((id) => ({ id })) } });
const doc = (...c: DocNode[]): Doc => ({ type: "doc", content: c });

// Three citations in the first paragraph, one in a table cell, one in a later paragraph.
const DOC = doc(
  p(t("Vitamin A "), cite(A), t(", malaria "), cite(B), t(" and zinc "), cite(C), t(".")),
  { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [p(t("Cell "), cite(B))] }] }] },
  p(t("Again "), cite(A, C)),
);

const citationPositions = (e: Editor) => {
  const out: number[] = [];
  e.state.doc.descendants((n, pos) => { if (n.type.name === "citation") out.push(pos); });
  return out;
};

let cleanup: (() => void) | null = null;
afterEach(() => { cleanup?.(); cleanup = null; document.body.innerHTML = ""; });

describe("citationIndexAt", () => {
  it("gives each citation its own place in document order, including several in one paragraph", () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const e = new Editor({ element: el, extensions: buildExtensions(""), content: DOC as never });
    const positions = citationPositions(e);
    expect(positions).toHaveLength(5);
    expect(positions.map((pos) => citationIndexAt(e.state.doc, pos))).toEqual([0, 1, 2, 3, 4]);
    expect(citationIndexAt(e.state.doc, 0)).toBe(-1);
    e.destroy();
  });
});

function Harness({ content, ctx, onEditor }: { content: Doc; ctx: CitationContext; onEditor: (e: Editor) => void }) {
  const editor = useEditor({ extensions: buildExtensions(""), content: content as never, immediatelyRender: true });
  if (editor) onEditor(editor);
  return createElement(CitationCtx.Provider, { value: ctx }, createElement(EditorContent, { editor }));
}

async function renderLabels(content: Doc, ctx: CitationContext): Promise<string[]> {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  let editor: Editor | null = null;
  await act(async () => { root.render(createElement(Harness, { content, ctx, onEditor: (e) => { editor = e; } })); });
  // Node views mount after the editor view; give React a few turns to draw them.
  for (let i = 0; i < 5 && el.querySelectorAll("[data-citation]").length < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  cleanup = () => { act(() => root.unmount()); (editor as Editor | null)?.destroy(); };
  return [...el.querySelectorAll("[data-citation]")].map((b) => (b.textContent ?? "").trim());
}

describe("citations in the editor", () => {
  it("shows each citation's own label when one paragraph has several (author-date)", async () => {
    const fmt = formatManuscript(DOC, items, apa);
    const shown = await renderLabels(DOC, { labels: fmt.labels, kind: fmt.kind, fallback: {}, onEdit: () => {} });
    expect(shown).toHaveLength(5);
    expect(shown[0]).toMatch(/Smith/);
    expect(shown[1]).toMatch(/Jones/);
    expect(shown[2]).toMatch(/Adams/);
    expect(shown[3]).toMatch(/Jones/);
    expect(shown[4]).toMatch(/Smith/);
    expect(shown[4]).toMatch(/Adams/);
  });

  it("shows each citation's own number when one paragraph has several (numeric)", async () => {
    const fmt = formatManuscript(DOC, items, vancouver);
    const shown = await renderLabels(DOC, { labels: fmt.labels, kind: fmt.kind, fallback: {}, onEdit: () => {} });
    expect(shown.slice(0, 3)).toEqual(["[1]", "[2]", "[3]"]);
    expect(shown[3]).toBe("[2]");
  });
});
