import { describe, expect, it } from "vitest";
import type { KnownRef } from "@/lib/assistant/citations";
import { fuseChunks } from "@/lib/pdf/hybrid";
import { callStructured } from "@/lib/ai/structured";
import { AiCallFailure } from "@/lib/ai/types";
import { z } from "zod";
import {
  docSections, draftToNodes, numbersIn, overlapScore, tablesText, traced, untracedResultNumbers, verifyConsistency, verifyDraft, verifyReview,
  buildDraftUser, cleanOutline, MAX_OUTLINE_POINTS, rewriteTask, verifyIdeas, verifyRewrite, verifySupport, type DraftSource, type SupportSource,
} from "../ai";
import type { Doc, DocNode } from "../doc";

const t = (text: string): DocNode => ({ type: "text", text });
const p = (text: string): DocNode => ({ type: "paragraph", content: [t(text)] });
const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
const cell = (type: "tableHeader" | "tableCell", text: string): DocNode => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [p(text)] });
const table = (rows: string[][]): DocNode => ({ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((c) => cell(i === 0 ? "tableHeader" : "tableCell", c)) })) });

const KNOWN: KnownRef[] = [{ id: "ref-1", families: ["Nakato"], year: 2021, doi: "10.1234/rop.2021" }];

const DOC: Doc = {
  type: "doc",
  content: [
    h("Introduction"),
    p("Retinopathy of prematurity is a leading cause of childhood blindness."),
    h("Methods"),
    p("We enrolled infants born before 32 weeks at two hospitals."),
    h("Statistical analysis", 2),
    p("Prevalence was estimated with a 95% confidence interval."),
    h("Results"),
    p("Of 312 infants screened in 2023, 57 had ROP (18.3%). Table 2 shows severity across 3 stages. Mean weight was 1480 g."),
    table([["Group", "n", "%"], ["Any ROP", "57", "18.27"], ["Screened", "312", ""]]),
    h("Discussion"),
    p("Our prevalence of 44% differs from earlier work."),
  ],
};

describe("reading the manuscript", () => {
  it("splits sections at headings, keeping subsections inside their parent", () => {
    const s = docSections(DOC);
    expect(s.map((x) => x.title)).toEqual(["Introduction", "Methods", "Statistical analysis", "Results", "Discussion"]);
    expect(s[1].text).toContain("32 weeks");
    expect(s[1].text).toContain("Statistical analysis");
    expect(s[1].text).toContain("95% confidence");
    expect(s[2].text).not.toContain("32 weeks");
    expect(s[3].text).toContain("Any ROP | 57 | 18.27");
  });

  it("reads tables row by row", () => {
    expect(tablesText(DOC)).toBe("Group | n | %\nAny ROP | 57 | 18.27\nScreened | 312 | ");
  });
});

describe("numbers", () => {
  it("reads numbers with thousands separators and skips labels when asked", () => {
    expect(numbersIn("n = 1,234 and 5.6")).toEqual(["1234", "5.6"]);
    expect(numbersIn("see Table 2 and Figure 3a; 47 infants", true)).toEqual(["47"]);
  });

  it("traces a number to an equal or rounded source value", () => {
    expect(traced("18.3", [18.27])).toBe(true);
    expect(traced("18", [18.27])).toBe(true);
    expect(traced("18.2", [18.27])).toBe(false);
    expect(traced("44", [18.27, 57])).toBe(false);
  });

  it("lists Results numbers found in no table or source, skipping years, labels and small counts", () => {
    const issues = untracedResultNumbers(DOC);
    expect(issues.map((i) => i.number)).toEqual(["1480"]);
    expect(issues[0].section).toBe("Results");
    expect(issues[0].excerpt).toContain("1480 g");
    expect(untracedResultNumbers(DOC, ["Mean birth weight 1480 g"])).toEqual([]);
  });
});

describe("rewrite", () => {
  const original = "We enrolled infants born before 32 weeks at two hospitals in Kampala.";
  it("can be applied when it adds no number or citation", () => {
    const r = verifyRewrite(original, { rewrite: "Infants born before 32 weeks were enrolled at two Kampala hospitals.", changes: ["Passive voice", ""] }, KNOWN);
    expect(r.canApply).toBe(true);
    expect(r.changes).toEqual(["Passive voice"]);
  });
  it("is blocked when it adds a number", () => {
    const r = verifyRewrite(original, { rewrite: "We enrolled 150 infants born before 32 weeks at two hospitals.", changes: [] }, KNOWN);
    expect(r.newNumbers).toEqual(["150"]);
    expect(r.canApply).toBe(false);
  });
  it("removes and blocks a citation that is not in the library", () => {
    const r = verifyRewrite(original, { rewrite: "As shown before (Smith et al., 2020), we enrolled infants born before 32 weeks.", changes: [] }, KNOWN);
    expect(r.text).not.toContain("Smith");
    expect(r.removedCitations.length).toBe(1);
    expect(r.canApply).toBe(false);
  });
});

describe("rewrite tasks", () => {
  it("needs a known voice or language for the modes that take one", () => {
    expect(rewriteTask("voice", "passive")).toContain("passive voice");
    expect(rewriteTask("voice", "sideways")).toBeNull();
    expect(rewriteTask("voice")).toBeNull();
    expect(rewriteTask("translate", "French")).toContain("into French");
    expect(rewriteTask("translate", "Klingon")).toBeNull();
    expect(rewriteTask("expand", "ignored")).toContain("half as long");
  });
});

describe("review", () => {
  const text = "Retinopathy of prematurity is a leading cause of childhood blindness.\nScreening coverage remains low in most districts.";
  it("keeps quotes found in the section and drops the others", () => {
    const out = verifyReview({ comments: [
      { kind: "evidence", quote: "leading cause of childhood blindness", comment: "Which source supports this?" },
      { kind: "clarity", quote: "coverage is very poor everywhere", comment: "Say where." },
      { kind: "structure", quote: null, comment: "Consider ending with the gap." },
    ] }, text, KNOWN);
    expect(out[0]).toMatchObject({ quote: "leading cause of childhood blindness", quoteNotFound: false });
    expect(out[1]).toMatchObject({ quote: null, quoteNotFound: true });
    expect(out[2]).toMatchObject({ quote: null, quoteNotFound: false });
  });
});

describe("find support", () => {
  const sources: SupportSource[] = [
    { n: 1, kind: "reference", refId: "ref-1", title: "ROP in Uganda", label: "Nakato 2021", text: "Among 300 infants screened, the prevalence of retinopathy of prematurity was 18 percent." },
    { n: 2, kind: "pdf", refId: null, title: "Kenya paper", label: "Kenya paper, PDF page 4", text: "Severe disease was found in 9% of the screened cohort.", documentId: "doc-1", page: 4 },
  ];
  it("keeps matches whose quote is in the named source, with that source's reference", () => {
    const out = verifySupport({ matches: [
      { source: 1, relation: "supports", quote: "the prevalence of retinopathy of prematurity was 18 percent", note: "Same population." },
      { source: 2, relation: "partly", quote: "a quote that is not there at all", note: "x" },
      { source: 9, relation: "supports", quote: "the prevalence of retinopathy", note: "x" },
      { source: 2, relation: "partly", quote: "Severe disease was found in 9%", note: "Severity only." },
    ] }, sources, KNOWN);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ refId: "ref-1", relation: "supports" });
    expect(out[1]).toMatchObject({ refId: null, documentId: "doc-1", page: 4 });
  });
});

describe("methods against protocol", () => {
  it("keeps items with at least one quote found", () => {
    const methods = "We enrolled infants born before 34 weeks at two hospitals.";
    const protocol = "Eligibility: infants born before 32 weeks of gestation.";
    const r = verifyConsistency({ items: [
      { kind: "differs", manuscript_quote: "infants born before 34 weeks", protocol_quote: "infants born before 32 weeks", issue: "Gestational age cut-off differs." },
      { kind: "not_in_protocol", manuscript_quote: "not in the methods text", protocol_quote: null, issue: "x" },
    ] }, methods, protocol, KNOWN);
    expect(r.items).toHaveLength(1);
    expect(r.dropped).toBe(1);
    expect(r.items[0].protocolQuote).toBe("infants born before 32 weeks");
  });
});

describe("draft", () => {
  const sources: DraftSource[] = [
    { n: 1, kind: "protocol", refId: null, label: "Study protocol", text: "Research question: What is the prevalence of ROP among preterm infants in Kampala?" },
    { n: 2, kind: "reference", refId: "ref-1", label: "Nakato 2021", text: "Among 300 infants screened, the prevalence of retinopathy of prematurity was 18 percent." },
    { n: 3, kind: "reference", refId: "not-saved", label: "Other", text: "Coverage was 40 percent." },
  ];
  it("cites only saved references, flags untraced numbers, fake sources and invented citations", () => {
    const d = verifyDraft({ paragraphs: [{ sentences: [
      { text: "In Uganda, 18 percent of screened infants had ROP.", sources: [2] },
      { text: "Coverage of screening is 40 percent.", sources: [3] },
      { text: "Prevalence may reach 60 percent.", sources: [2] },
      { text: "This study asks how common ROP is in Kampala.", sources: [1, 7] },
      { text: "Earlier work agreed (Smith et al., 2019).", sources: [] },
    ] }], gaps: ["No local data on treatment."] }, sources, KNOWN);
    const [a, b, c, e, f] = d.paragraphs[0];
    expect(a).toMatchObject({ refIds: ["ref-1"], flags: [] });
    expect(b.refIds).toEqual([]);
    expect(b.flags).toEqual([]);
    expect(c.flags[0]).toMatch(/60/);
    expect(e.flags[0]).toMatch(/does not exist/);
    expect(f.text).not.toContain("Smith");
    expect(f.flags[0]).toMatch(/not in your library/);
    expect(d.gaps).toEqual(["No local data on treatment."]);
  });

  it("builds editor paragraphs from unflagged sentences, with a citation before the full stop", () => {
    const nodes = draftToNodes({ gaps: [], paragraphs: [[
      { text: "In Uganda, 18 percent of screened infants had ROP.", refIds: ["ref-1"], sourceLabels: [], flags: [] },
      { text: "Prevalence may reach 60 percent.", refIds: [], sourceLabels: [], flags: ["60 could not be found"] },
      { text: "Screening is still patchy", refIds: [], sourceLabels: [], flags: [] },
    ], [{ text: "Dropped.", refIds: [], sourceLabels: [], flags: ["x"] }]] });
    expect(nodes).toEqual([{ type: "paragraph", content: [
      { type: "text", text: "In Uganda, 18 percent of screened infants had ROP " },
      { type: "citation", attrs: { items: [{ id: "ref-1" }] } },
      { type: "text", text: "." },
      { type: "text", text: " " },
      { type: "text", text: "Screening is still patchy." },
    ] }]);
  });
});

describe("ideas and outline", () => {
  const sources: DraftSource[] = [
    { n: 1, kind: "protocol", refId: null, label: "Study protocol", text: "Research question: What is the prevalence of ROP among preterm infants in Kampala?" },
    { n: 2, kind: "reference", refId: "ref-1", label: "Nakato 2021", text: "Among 300 infants screened, the prevalence of retinopathy of prematurity was 18 percent." },
  ];
  it("keeps the role, checks quotes and numbers, and flags points with no material", () => {
    const r = verifyIdeas({ ideas: [
      { point: "About 18 percent of screened preterm infants in Uganda had ROP.", role: "evidence", sources: [2], quotes: [{ source: 2, quote: "the prevalence of retinopathy of prematurity was 18 percent" }] },
      { point: "Half of infants are never screened.", role: "gap", sources: [] },
      { point: "Prevalence reached 25 percent in one unit.", role: "evidence", sources: [2], quotes: [{ source: 2, quote: "made up words" }] },
    ], missing: ["Treatment outcomes", "(Smith et al., 2019) found otherwise"] }, sources, KNOWN);
    expect(r.ideas[0]).toMatchObject({ role: "evidence", refIds: ["ref-1"], flags: [] });
    expect(r.ideas[0].evidence?.[0].quote).toContain("18 percent");
    expect(r.ideas[1].flags[0]).toMatch(/no material/);
    expect(r.ideas[2].flags[0]).toMatch(/25/);
    expect(r.ideas[2].evidence?.[0].quote).toBeNull();
    expect(r.missing[0]).toBe("Treatment outcomes");
    expect(r.missing[1]).not.toContain("Smith");
  });
  it("cleans the outline and puts it in the draft request in order", () => {
    const outline = cleanOutline(["  First   point ", "", 42, "x".repeat(400), ...Array(20).fill("more")]);
    expect(outline[0]).toBe("First point");
    expect(outline[1]).toBe("42");
    expect(outline[2]).toHaveLength(300);
    expect(outline).toHaveLength(MAX_OUTLINE_POINTS);
    expect(cleanOutline("not a list")).toEqual([]);
    const user = buildDraftUser("Introduction", "", sources, ["Burden", "Gap"]);
    expect(user).toContain("OUTLINE (in this order):\n1. Burden\n2. Gap");
    expect(buildDraftUser("Introduction", "", sources)).not.toContain("OUTLINE");
  });
});

describe("retrieval helpers", () => {
  it("ranks text by shared words", () => {
    expect(overlapScore("screening coverage Uganda", "Coverage of screening in Kenya")).toBeCloseTo(2 / 3);
    expect(overlapScore("an of", "anything")).toBe(0);
  });

  it("fuses word and meaning passages, putting passages found by both first and dropping weak meaning matches", () => {
    const row = (id: number) => ({ chunk_id: id, document_id: "d", page: id, idx: 0, text: `passage ${id}` });
    const out = fuseChunks([row(1), row(2)], [{ ...row(2), similarity: 0.8 }, { ...row(3), similarity: 0.5 }, { ...row(4), similarity: 0.1 }], 10);
    expect(out.map((r) => r.chunk_id)).toEqual([2, 1, 3]);
    expect(out[0]).toEqual(row(2));
  });
});

describe("callStructured", () => {
  const schema = z.object({ ok: z.boolean() });
  const fake = (response: object) => {
    const calls: unknown[] = [];
    const client = { messages: { parse: async (body: unknown) => { calls.push(body); return response; } } };
    return { client: client as never, calls };
  };
  const args = { model: "claude-sonnet-5-5", maxTokens: 1000, system: "s", user: "u", schema, effort: "low" as const, signal: new AbortController().signal };

  it("sends the effort explicitly and returns the parsed output with usage", async () => {
    const f = fake({ stop_reason: "end_turn", parsed_output: { ok: true }, usage: { input_tokens: 10, output_tokens: 5 } });
    const r = await callStructured(f.client, args);
    expect(r.value).toEqual({ ok: true });
    expect(r.usage).toMatchObject({ input: 10, output: 5 });
    expect((f.calls[0] as { output_config: { effort: string } }).output_config.effort).toBe("low");
  });

  it("reports a refusal as refused, with its usage", async () => {
    const f = fake({ stop_reason: "refusal", parsed_output: null, usage: { input_tokens: 10, output_tokens: 1 } });
    await expect(callStructured(f.client, args)).rejects.toMatchObject({ kind: "refused", usage: { input: 10 } });
  });

  it("reports an answer cut off at max_tokens as unreadable, with its usage", async () => {
    const f = fake({ stop_reason: "max_tokens", parsed_output: null, usage: { input_tokens: 10, output_tokens: 1000 } });
    const err = await callStructured(f.client, args).catch((e) => e);
    expect(err).toBeInstanceOf(AiCallFailure);
    expect(err).toMatchObject({ kind: "invalid_output", usage: { output: 1000 } });
  });
});
