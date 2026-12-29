import { describe, expect, it } from "vitest";
import { countAiDrafts, isOutdated, objectiveInsertIndex, objectiveSection, planInsertions, resultKeysIn, resultsChapter } from "../results-fill";
import { linkedTableNode, tableHash, tableUpdate } from "../linked-table";
import { validateDoc, DocError, type Doc, type DocNode } from "../doc";
import { buildTemplateDoc } from "../templates";

const h = (level: number, text: string): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const p = (text = ""): DocNode => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");
const A1 = "11111111-1111-4111-8111-111111111111";
const A2 = "22222222-2222-4222-8222-222222222222";
const C1 = "33333333-3333-4333-8333-333333333333";

const doc = (content: DocNode[]): Doc => ({ type: "doc", content });
const thesis = doc([
  h(1, "Chapter 3: Methods"), p("We did things."),
  h(1, "Chapter 4: Results"), p("Intro to results."),
  h(2, "Specific objective 1: To determine the prevalence of cataract"), p("My own words."), p(),
  h(2, "Specific objective 10: Something else entirely"),
  h(1, "Chapter 5: Discussion"), p(),
]);

describe("finding where results go", () => {
  it("finds the Results chapter and an objective's section by its label, not a longer number", () => {
    const ch = resultsChapter(thesis)!;
    expect(ch).toEqual({ heading: 2, end: 8 });
    expect(objectiveSection(thesis, ch, "Specific objective 1")).toEqual({ heading: 4, end: 7 });
    expect(objectiveSection(thesis, ch, "Specific objective 10")).toEqual({ heading: 7, end: 8 });
    expect(objectiveSection(thesis, ch, "Specific objective 2")).toBeNull();
  });
  it("finds a section by the objective's words when the label was removed", () => {
    const d = doc([h(1, "Findings"), h(2, "Prevalence: to determine the prevalence of cataract"), p("x")]);
    expect(objectiveSection(d, resultsChapter(d)!, "Specific objective 1", "To determine the prevalence of cataract")).toEqual({ heading: 1, end: 3 });
  });
  it("ignores headings that only mention results in passing", () => {
    expect(resultsChapter(doc([h(1, "Dissemination of results"), h(1, "Discussion of results")]))).toBeNull();
  });
  it("puts drafted text at the end of the section, before the empty paragraphs left there", () => {
    expect(objectiveInsertIndex(thesis, "Specific objective 1")).toBe(6);
    expect(objectiveInsertIndex(thesis, "Specific objective 3")).toBeNull();
  });
  it("works on the real dissertation and thesis templates", () => {
    for (const t of ["dissertation", "thesis", "study_report"] as const) expect(resultsChapter(buildTemplateDoc(t))).not.toBeNull();
  });
});

describe("planning the inserts", () => {
  const item = (key: string, text: string) => ({ key, nodes: [p(text)] });
  it("adds to an existing section and gives a missing objective its own heading at the end of the chapter", () => {
    const plan = planInsertions(thesis, [
      { label: "Specific objective 1", description: "To determine the prevalence of cataract", items: [item("t:aaaaaaaa:0", "T1")] },
      { label: "Specific objective 2", description: "To find the causes", items: [item("c:" + C1, "F1")] },
      { label: "Specific objective 3", description: "Nothing yet", items: [] },
    ]);
    expect(plan.noChapter).toBe(false);
    expect(plan.placed).toEqual(["t:aaaaaaaa:0", "c:" + C1]);
    // Last first, so each insert leaves the earlier indexes valid.
    expect(plan.inserts.map((i) => i.index)).toEqual([8, 6]);
    expect(plan.inserts[0].nodes.map(plain)).toEqual(["Specific objective 2: To find the causes", "F1"]);
    expect(plan.inserts[1].nodes.map(plain)).toEqual(["T1"]);
  });
  it("places nothing, and says so, when there is no Results chapter", () => {
    const plan = planInsertions(doc([h(1, "Introduction")]), [{ label: "Specific objective 1", description: "x", items: [item("t:aaaaaaaa:0", "T1")] }]);
    expect(plan).toEqual({ inserts: [], placed: [], noChapter: true });
  });
});

describe("knowing what is already placed", () => {
  it("counts an older run of the same analysis, and linked figures", () => {
    const table = linkedTableNode({ title: "T", columns: ["a"], rows: [[1]] }, { analysisId: A1, tableIndex: 2 }, (v) => String(v));
    const d = doc([table, { type: "figure", attrs: { path: "x", linkedChart: C1 } }, { type: "aiDraft", content: [p("x")] }]);
    expect([...resultKeysIn(d, new Map([[A1, "abcdef12"]]))]).toEqual(["t:abcdef12:2", `c:${C1}`]);
    expect(countAiDrafts(d)).toBe(1);
  });
  it("marks a draft outdated only when its result was re-run", () => {
    const known = new Set([A1, A2]);
    expect(isOutdated([A1], new Set([A1]), known)).toBe(false);
    expect(isOutdated([A1], new Set([A2]), known)).toBe(true);
    expect(isOutdated(["44444444-4444-4444-8444-444444444444"], new Set([A2]), known)).toBe(false);
  });
});

describe("updating a linked table", () => {
  const fmt = (v: string | number | null) => String(v ?? "");
  const placed = linkedTableNode({ title: "T", columns: ["n", "%"], rows: [[10, 50]] }, { analysisId: A1, tableIndex: 0 }, fmt);
  const sameAgain = linkedTableNode({ title: "T", columns: ["n", "%"], rows: [[10, 50]] }, { analysisId: A1, tableIndex: 0 }, fmt);
  const rerun = linkedTableNode({ title: "T", columns: ["n", "%"], rows: [[12, 60]] }, { analysisId: A2, tableIndex: 0 }, fmt);
  const edited: DocNode = JSON.parse(JSON.stringify(placed).replace('"10"', '"10 (ten)"'));
  it("keeps a hash of the table's text", () => {
    expect(placed.attrs?.linkedHash).toBe(tableHash(placed));
    expect(tableHash(edited)).not.toBe(tableHash(placed));
  });
  it("replaces an unedited table and leaves an unchanged one alone", () => {
    expect(tableUpdate(placed, sameAgain)).toBe("same");
    expect(tableUpdate(placed, rerun)).toBe("replace");
  });
  it("never replaces a table edited in the manuscript, and says when its result changed", () => {
    expect(tableUpdate(edited, sameAgain)).toBe("kept");
    expect(tableUpdate(edited, rerun)).toBe("kept_changed");
  });
  it("updates a table placed before hashes were kept", () => {
    const legacy = { ...placed, attrs: { linkedAnalysis: A1, linkedTable: 0 } };
    expect(tableUpdate(legacy, sameAgain)).toBe("replace");
  });
});

describe("the stored document", () => {
  it("keeps the placed results list, a linked table's hash and change mark, and AI drafts", () => {
    const table = linkedTableNode({ title: "T", columns: ["a"], rows: [[1]] }, { analysisId: A1, tableIndex: 0 }, (v) => String(v));
    table.attrs!.linkChanged = true;
    const input = {
      type: "doc", attrs: { resultsPlaced: ["t:abcdef12:0", `c:${C1}`, "bad key", "t:abcdef12:0"] },
      content: [table, { type: "aiDraft", attrs: { objective: A2, analyses: [A1, "nope"], untraced: ["12.5"], outdated: true }, content: [p("Prevalence was 12.5%.")] }],
    };
    const out = validateDoc(input);
    expect(out.attrs).toEqual({ resultsPlaced: ["t:abcdef12:0", `c:${C1}`] });
    expect(out.content[0].attrs).toEqual({ linkedAnalysis: A1, linkedTable: 0, linkedHash: table.attrs!.linkedHash, linkChanged: true });
    expect(out.content[1].attrs).toEqual({ objective: A2, analyses: [A1], untraced: ["12.5"], outdated: true });
  });
  it("refuses an AI draft holding anything but paragraphs", () => {
    expect(() => validateDoc({ type: "doc", content: [{ type: "aiDraft", content: [h(2, "x")] }] })).toThrow(DocError);
    expect(() => validateDoc({ type: "doc", content: [{ type: "aiDraft", content: [] }] })).toThrow(DocError);
  });
  it("leaves out an empty placed list", () => {
    expect(validateDoc({ type: "doc", attrs: { resultsPlaced: [] }, content: [] })).toEqual({ type: "doc", content: [] });
  });
});
