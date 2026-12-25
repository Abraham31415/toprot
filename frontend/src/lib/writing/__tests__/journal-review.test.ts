import { describe, expect, it } from "vitest";
import { buildJournalReviewUser, JournalReviewSchema, parseJournalReview, verifyJournalReview } from "../journal-review";
import type { Doc, DocNode } from "../doc";

const t = (text: string): DocNode => ({ type: "text", text });
const p = (text: string): DocNode => ({ type: "paragraph", content: [t(text)] });
const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });

const doc: Doc = { type: "doc", content: [
  h("Introduction"), p("Glaucoma is a leading cause of irreversible blindness in sub-Saharan Africa."),
  h("Methods"), p("We screened 412 adults attending outreach camps in Mbarara district between March and June."),
] };
const aims = "The journal publishes clinical and public health research on eye disease in low-resource settings.";
const base = {
  scope: { verdict: "fits" as const, reason: "Eye disease in a low-resource setting.", aims_quote: "public health research on eye disease in low-resource settings", manuscript_quote: "Glaucoma is a leading cause of irreversible blindness" },
  comments: [
    { area: "presentation" as const, severity: "minor" as const, comment: "Name the months in full.", quote: null },
    { area: "methods" as const, severity: "major" as const, comment: "Say how adults were chosen at the camps.", quote: "We screened 412 adults attending outreach camps" },
    { area: "results" as const, severity: "major" as const, comment: "Report the prevalence.", quote: "a prevalence of 12 percent was found" },
  ],
  strengths: ["A large community sample."],
};

describe("journal fit review", () => {
  it("keeps quotes found in the manuscript and the aims, puts major comments first, and flags quotes it cannot find", () => {
    const r = verifyJournalReview(JournalReviewSchema.parse(base), { doc, aims, journal: "Eye", type: "original", at: new Date("2026-12-25T10:00:00Z") });
    expect(r.scope).toMatchObject({ verdict: "fits", aimsQuote: "public health research on eye disease in low-resource settings" });
    expect(r.scope.manuscriptQuote).toBe("Glaucoma is a leading cause of irreversible blindness");
    expect(r.comments.map((c) => c.severity)).toEqual(["major", "major", "minor"]);
    expect(r.comments[0]).toMatchObject({ area: "methods", quote: "We screened 412 adults attending outreach camps", quoteNotFound: false });
    // An invented quote never reaches the author.
    expect(r.comments[1]).toMatchObject({ area: "results", quote: null, quoteNotFound: true });
    expect(r.comments[2]).toMatchObject({ quote: null, quoteNotFound: false });
    expect(r.at).toBe("2026-12-25T10:00:00.000Z");
    expect(parseJournalReview(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(parseJournalReview({ journal: "Eye" })).toBeNull();
  });

  it("gives no scope verdict without the aims and scope, and warns when the aims quote is not there", () => {
    const none = verifyJournalReview(JournalReviewSchema.parse(base), { doc, aims: "  ", journal: "Eye", type: "original" });
    expect(none.scope.verdict).toBe("unclear");
    expect(none.scope.aimsQuote).toBeNull();
    expect(none.hadAims).toBe(false);
    const made = verifyJournalReview(JournalReviewSchema.parse({ ...base, scope: { ...base.scope, aims_quote: "surgical research only" } }), { doc, aims, journal: "Eye", type: "original" });
    expect(made.scope.verdict).toBe("fits");
    expect(made.scope.reason).toMatch(/judge the scope yourself/);
  });

  it("gives the model the journal, the article type, the limits check and the aims", () => {
    const u = buildJournalReviewUser({ journal: "Eye", type: "case_report", fit: [{ id: "words", label: "Main text", status: "over", detail: "700 of 600 words: 100 over." }], aims: "", title: "A case", text: "## Introduction\nText" });
    expect(u).toContain("JOURNAL: Eye");
    expect(u).toContain("ARTICLE TYPE: a case report");
    expect(u).toContain("- Main text: over. 700 of 600 words: 100 over.");
    expect(u).toContain("AIMS AND SCOPE (pasted by the author):\n(none given)");
  });
});
