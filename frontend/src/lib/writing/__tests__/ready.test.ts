import { describe, expect, it } from "vitest";
import { guidelineFor, readyList, type ReadyInput } from "../ready";
import type { CitationCheck } from "../checks";
import type { JournalReview } from "../journal-review";

const clean: CitationCheck = { paragraphs: [], statistics: [], missing: [], unverifiable: [], neverCited: [] };
const review = (over: Partial<JournalReview> = {}): JournalReview => ({
  journal: "Eye", type: "original", at: "2026-12-25T10:00:00.000Z", hadAims: true,
  scope: { verdict: "fits", reason: "", aimsQuote: null, manuscriptQuote: null }, comments: [], strengths: [], ...over,
});
const base: ReadyInput = { journal: "Eye", fit: [], journalStyleId: "eye", styleId: "eye", citations: clean, reporting: null, review: review() };
const byId = (i: ReadyInput) => new Map(readyList(i).map((x) => [x.id, x]));

describe("ready to submit", () => {
  it("is all done when every check that exists has passed", () => {
    expect(readyList(base).every((x) => x.status === "ok")).toBe(true);
  });

  it("asks for a journal first, and says plainly what has not been checked", () => {
    const none = byId({ ...base, journal: null, journalStyleId: null, review: null });
    expect(none.get("journal")).toMatchObject({ status: "open" });
    expect(none.has("style")).toBe(false);
    expect(none.has("review")).toBe(false);
    expect(byId({ ...base, fit: null }).get("journal")?.status).toBe("open");
    expect(byId({ ...base, review: null }).get("review")).toMatchObject({ status: "open", detail: "Not run yet for Eye." });
    // A review for another journal does not count for this one.
    expect(byId({ ...base, review: review({ journal: "BJO" }) }).get("review")?.status).toBe("open");
  });

  it("lists what to do: limits, style, citations, reporting marks and the review", () => {
    const r = byId({
      ...base,
      fit: [{ id: "words", label: "Main text", status: "over", detail: "" }, { id: "abstract", label: "Abstract", status: "ok", detail: "" }],
      styleId: "apa",
      citations: { ...clean, statistics: [{ block: 1, section: "Introduction", sentence: "12% had it." }], missing: [{ id: "x", block: 2, sentence: "s" }, { id: "y", block: 3, sentence: "t" }] },
      reporting: { name: "STROBE", total: 22, marks: { "1a": "reported", "1b": "not_applicable", "2": "missing" } },
      review: review({ comments: [{ area: "methods", severity: "major", comment: "c", quote: null, quoteNotFound: false }], scope: { verdict: "partly", reason: "", aimsQuote: null, manuscriptQuote: null } }),
    });
    expect(r.get("journal")).toMatchObject({ status: "todo", detail: "1 thing to fix for Eye, listed below." });
    expect(r.get("style")?.status).toBe("todo");
    expect(r.get("citations")?.detail).toBe("1 figure with no citation; 2 citations to a reference no longer in the project. See AI, then Check citations.");
    expect(r.get("reporting")).toMatchObject({ label: "STROBE", status: "todo", detail: "2 of 22 items marked reported or not applicable; 20 items to look at." });
    expect(r.get("review")).toMatchObject({ status: "todo", detail: "1 major comment and a question about the scope in the last review, below." });
    expect(byId({ ...base, reporting: { name: "CARE", total: 13, marks: {} } }).get("reporting")?.status).toBe("open");
  });

  it("picks the guideline from the template, then from the design", () => {
    expect(guidelineFor("case_report", "strobe")).toBe("care");
    expect(guidelineFor("systematic_review", null)).toBe("prisma");
    expect(guidelineFor("original_article", "strobe")).toBe("strobe");
    expect(guidelineFor("narrative_review", "prisma")).toBeNull();
  });
});
