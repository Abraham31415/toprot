import { describe, expect, it } from "vitest";
import { referencesHeadingIndex, type Doc, type DocNode } from "../doc";
import { findHeading, insertChapterTwo, insertFrameworkFigure } from "../protocol-document";
import { buildBlockContent, contentText, type ProtocolSnapshot } from "../protocol-blocks";
import { TEMPLATES } from "../templates";

const h = (level: number, text: string): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const p = (text?: string): DocNode => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
const doc = (...content: DocNode[]): Doc => ({ type: "doc", content });

describe("the full protocol document", () => {
  it("has a Study protocol template with references before the appendices", () => {
    const t = TEMPLATES.find((x) => x.id === "protocol");
    expect(t?.name).toBe("Study protocol");
    const headings = (t?.sections ?? []).map((x) => x.title);
    expect(headings.indexOf("References")).toBeGreaterThan(-1);
    expect(headings.indexOf("References")).toBeLessThan(headings.findIndex((x) => x.startsWith("Appendices")));
  });

  it("puts chapter two under its heading, one heading level lower, with pictures kept as captions", () => {
    const protocol = doc(h(1, "Chapter one: Introduction"), p("Intro"), h(1, "Chapter two: Literature review"), p(), h(1, "Chapter three: Methodology"));
    const review = doc(h(1, "Prevalence"), p("Studies found..."), { type: "figure", attrs: { path: "x.png", caption: "Map of studies" } }, { type: "figure", attrs: { path: "y.png" } }, p(), h(2, "Gap"), h(3, "Deep"));
    const out = insertChapterTwo(protocol, review);
    expect(findHeading(out, "chapter two")).toBe(2);
    expect(out.content.slice(3, 8).map((n) => n.type)).toEqual(["heading", "paragraph", "paragraph", "heading", "heading"]);
    expect(out.content[3].attrs?.level).toBe(2);
    expect(out.content[6].attrs?.level).toBe(3);
    expect(out.content[7].attrs?.level).toBe(3);
    expect(contentText([out.content[5]])).toBe("[Figure: Map of studies]");
    expect(out.content[8]).toEqual(h(1, "Chapter three: Methodology"));
  });

  it("leaves the document as it is without a chapter two heading or with an empty review", () => {
    const protocol = doc(h(1, "Chapter two: Literature review"), p());
    expect(insertChapterTwo(protocol, doc(p()))).toBe(protocol);
    const none = doc(h(1, "Methods"));
    expect(insertChapterTwo(none, doc(p("x")))).toBe(none);
  });

  it("puts the framework picture after the protocol text under its heading", () => {
    const d = doc(h(2, "Conceptual framework"), { type: "protocolBlock", attrs: { field: "conceptual_framework" } }, p(), h(2, "Scope of the study"));
    const out = insertFrameworkFigure(d, { path: "u/m/f.png", width: 900, height: 560 });
    expect(out?.content[2].type).toBe("figure");
    expect(out?.content[2].attrs?.path).toBe("u/m/f.png");
    expect(insertFrameworkFigure(doc(h(1, "Methods")), { path: "a", width: 1, height: 1 })).toBeNull();
  });
});

const P: ProtocolSnapshot = {
  version: 1,
  research_question: "What is the prevalence of cataract?",
  study_title: "Cataract in Kampala",
  principal_investigator_name: "A. Researcher",
  site: "Mulago",
  data_collection_methods: "An interview and an eye examination.\n\nAbout 30 minutes.",
  ethical_approval_body: "SOMREC.",
  objectives: [{ objective_type: "primary", description: "To determine the prevalence of cataract" }],
  background: { sections: [] },
};

describe("protocol parts for the document", () => {
  it("writes a consent form only from what the protocol says, and none for an empty protocol", () => {
    const text = contentText(buildBlockContent("consent_form", P));
    expect(text).toContain("Study title: Cataract in Kampala");
    expect(text).toContain("led by A. Researcher");
    expect(text).toContain("To determine the prevalence of cataract.");
    expect(text).toContain("About 30 minutes.");
    expect(text).toContain("submitted for review to SOMREC.");
    expect(text).not.toContain("Risks and benefits");
    expect(buildBlockContent("consent_form", { version: 1 } as ProtocolSnapshot)).toEqual([]);
  });

  it("lists each questionnaire with its questions and options", () => {
    const text = contentText(buildBlockContent("questionnaires", { ...P, questionnaires: [{ title: "Eye survey", version: 2, language: "", items: [
      { kind: "section", text: "Section A" }, { kind: "question", text: "1. Sex" }, { kind: "option", text: "Male" }, { kind: "option", text: "Female" },
    ] }] } as ProtocolSnapshot));
    expect(text).toContain("Eye survey (version 2)");
    expect(text).toContain("1. Sex");
    expect(text).toContain("Female");
  });

  it("leaves out the analysis plan's rows when there are none, keeping the methods", () => {
    const text = contentText(buildBlockContent("analysis_plan", { ...P, statistical_methods: "Logistic regression", significance_level: 0.05 }));
    expect(text).toContain("Logistic regression");
    expect(text).toContain("p < 0.05");
  });
});

describe("background parts keep their citations", () => {
  it("cites the filed references a field quoted, and drops ids that are not references", () => {
    const ref = "0b0c5a10-1d2e-4f3a-9b8c-7d6e5f4a3b2c";
    const nodes = buildBlockContent("problem_statement", { ...P, background: { problem: "Cataract is common", gap: "No local data", refs: { problem: [ref, "not-an-id"] } } });
    expect(nodes).toHaveLength(2);
    // The citation sits inside the sentence, before its full stop.
    expect(nodes[0].content).toEqual([
      { type: "text", text: "Cataract is common " }, { type: "citation", attrs: { items: [{ id: ref }] } }, { type: "text", text: "." },
    ]);
    expect(nodes[1].content).toHaveLength(1);
    expect(buildBlockContent("justification", P)).toEqual([]);
  });
});

describe("chapter two with its own References heading", () => {
  it("drops the review's References heading, so the protocol's reference list stays under the protocol's own heading", () => {
    const review = doc(h(1, "Introduction"), p("Cataract is the leading cause of blindness."), h(1, "References"), p());
    const protocol = insertChapterTwo(doc(h(1, "Chapter two: Literature review"), p(), h(1, "References"), p(), h(1, "Appendices")), review);
    expect(protocol.content.filter((n) => n.type === "heading" && (n.content ?? []).map((c) => c.text).join("") === "References")).toHaveLength(1);
    const at = referencesHeadingIndex(protocol);
    expect(protocol.content[at - 1]).toEqual(p("Cataract is the leading cause of blindness."));
  });
});
