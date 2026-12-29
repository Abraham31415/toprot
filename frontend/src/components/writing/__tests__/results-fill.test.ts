// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import type { Editor as ReactEditor } from "@tiptap/react";
import { buildExtensions } from "../extensions";
import { validateDoc, type Doc, type DocNode } from "@/lib/writing/doc";

// The dissertation's results, filled in the real editor: placed under their objective, kept up to date, never over the writer's edits,
// and not placed again once removed.

const S = "99999999-9999-4999-8999-999999999999", MS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OBJ = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const RUN1 = "11111111-1111-4111-8111-111111111111", RUN2 = "22222222-2222-4222-8222-222222222222";

const tables: Record<string, { rows: (string | number)[][] }> = {};
vi.mock("@/app/studies/[id]/writing/actions", () => ({
  getLinkedTable: async (_s: string, id: string, k: number) => {
    // Any run of the series answers with the newest run's table, as the server does.
    const newest = tables[RUN2] ? RUN2 : RUN1;
    return { table: { title: `Table of ${newest === RUN2 ? "run 2" : "run 1"}`, columns: ["Group", "n"], rows: tables[newest].rows, version: 1, analysisId: newest, tableIndex: k, stale: false } };
  },
  resultsByObjective: async () => ({ error: "not used" }),
}));
vi.mock("../linked-figure", () => ({
  updateLinkedFigures: async () => ({ found: 0, text: "" }),
  drawLinkedChart: async () => { throw new Error("no charts here"); },
}));

const { fillResults } = await import("../results-fill");

const h = (level: number, text: string): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const p = (text = ""): DocNode => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
const start: Doc = { type: "doc", content: [h(1, "Chapter 4: Results"), h(2, "Specific objective 1: To estimate prevalence"), p("My words."), p(), h(1, "Chapter 5: Discussion")] };

function make(content: Doc) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return new Editor({ element: el, extensions: buildExtensions(""), content: content as never }) as unknown as ReactEditor;
}
const data = (runId: string) => ({
  objectives: [{ ref: OBJ, label: "Specific objective 1", short: "SO1", description: "To estimate prevalence" }],
  basis: null,
  analyses: [{ id: runId, title: "Prevalence", objectiveRef: OBJ, tables: ["Prevalence"], key: "abcdef12", runIds: runId === RUN2 ? [RUN1, RUN2] : [RUN1] }],
  charts: [],
});
const blocks = (e: ReactEditor) => (e.getJSON() as Doc).content.map((n) => n.type === "table" ? `table:${(n.content ?? []).map((r) => (r.content ?? []).map((c) => (c.content?.[0]?.content?.[0]?.text) ?? "").join(",")).join("/")}` : `${n.type}:${(n.content ?? []).map((c) => c.text ?? "").join("")}`);

describe("filling the results chapter", () => {
  beforeEach(() => { for (const k of Object.keys(tables)) delete tables[k]; tables[RUN1] = { rows: [["Cataract", "10"]] }; });

  it("places a result under its objective once, records it, and stores a valid document", async () => {
    const e = make(start);
    const r = await fillResults(S, e, USER, MS, data(RUN1));
    expect(r.text).toMatch(/placed 1 table/);
    expect(blocks(e)).toEqual(["heading:Chapter 4: Results", "heading:Specific objective 1: To estimate prevalence", "paragraph:My words.", "paragraph:Table of run 1", "table:Group,n/Cataract,10", "paragraph:", "heading:Chapter 5: Discussion", "paragraph:"]);
    const saved = validateDoc(e.getJSON(), MS);
    expect(saved.attrs?.resultsPlaced).toEqual(["t:abcdef12:0"]);
    // Opening again places nothing more.
    const again = await fillResults(S, e, USER, MS, data(RUN1));
    expect(again.text).toBe("");
    expect(blocks(e).filter((b) => b.startsWith("table")).length).toBe(1);
    e.destroy();
  });

  it("updates the table when the analysis is re-run, unless it was edited here, and then marks it", async () => {
    const e = make(start);
    await fillResults(S, e, USER, MS, data(RUN1));
    tables[RUN2] = { rows: [["Cataract", "12"]] };
    const r = await fillResults(S, e, USER, MS, data(RUN2));
    expect(r.text).toMatch(/updated 1 table/);
    expect(blocks(e)).toContain("table:Group,n/Cataract,12");

    // The writer edits a cell; the result changes again: their table stays, marked.
    let cellPos = -1;
    e.state.doc.descendants((n, pos) => { if (n.isText && n.text === "12") cellPos = pos; return true; });
    e.chain().insertContentAt({ from: cellPos, to: cellPos + 2 }, "12 (edited)").run();
    tables[RUN2] = { rows: [["Cataract", "14"]] };
    const kept = await fillResults(S, e, USER, MS, data(RUN2));
    expect(kept.text).toMatch(/kept 1 table you edited/);
    expect(blocks(e)).toContain("table:Group,n/Cataract,12 (edited)");
    const table = (e.getJSON() as Doc).content.find((n) => n.type === "table")!;
    expect(table.attrs?.linkChanged).toBe(true);
    e.destroy();
  });

  it("does not put back a result the writer removed", async () => {
    const e = make(start);
    await fillResults(S, e, USER, MS, data(RUN1));
    let at = -1, size = 0;
    e.state.doc.forEach((n, pos) => { if (n.type.name === "table") { at = pos; size = n.nodeSize; } });
    e.view.dispatch(e.state.tr.delete(at, at + size));
    const r = await fillResults(S, e, USER, MS, data(RUN1));
    expect(r.text).toBe("");
    expect(blocks(e).some((b) => b.startsWith("table"))).toBe(false);
    e.destroy();
  });

  it("marks an AI draft written from a run that has since been replaced", async () => {
    const e = make({ ...start, content: [...start.content, { type: "aiDraft", attrs: { objective: OBJ, analyses: [RUN1], untraced: [] }, content: [p("Prevalence was 10.")] }] });
    tables[RUN2] = { rows: [["Cataract", "12"]] };
    const r = await fillResults(S, e, USER, MS, data(RUN2));
    expect(r.text).toMatch(/1 AI draft marked/);
    const draft = (e.getJSON() as Doc).content.find((n) => n.type === "aiDraft")!;
    expect(draft.attrs?.outdated).toBe(true);
    expect(validateDoc(e.getJSON(), MS).content.find((n) => n.type === "aiDraft")?.attrs?.outdated).toBe(true);
    e.destroy();
  });
});
