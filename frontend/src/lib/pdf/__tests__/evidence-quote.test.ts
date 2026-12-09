import { describe, expect, it } from "vitest";
import { appendEntry, COMPARE_TO_EVIDENCE, evidenceEntry, quoteOnPage } from "../evidence-quote";
import { COMPARE_FIELDS } from "../qa";
import { EVIDENCE_COLUMNS } from "@/lib/evidence/model";

const PAGE = "Among 300 infants screened, the prevalence of retinopathy of prematurity was 18% (95% CI 14–23).\n\nOxygen was not monitored continuously. Only two hospitals were included.";

describe("quoteOnPage", () => {
  it("returns the document's own words for a quote from the Text view", () => {
    expect(quoteOnPage(PAGE, "the prevalence of retinopathy of prematurity was 18% (95% CI 14-23)")).toBe("the prevalence of retinopathy of prematurity was 18% (95% CI 14–23)");
  });
  it("accepts a selection from the drawn page that differs in line-end hyphens and spacing, keeping the selection", () => {
    expect(quoteOnPage(PAGE, "the preva- lence of retino pathy")).toBe("the preva- lence of retino pathy");
  });
  it("accepts fragments joined by ... in order only", () => {
    expect(quoteOnPage(PAGE, "Among 300 infants screened ... Only two hospitals were included")).toBe("Among 300 infants screened ... Only two hospitals were included");
    expect(quoteOnPage(PAGE, "Only two hospitals were included ... Among 300 infants screened")).toBeNull();
  });
  it("refuses words that are not on the page, and fragments too short to check", () => {
    expect(quoteOnPage(PAGE, "the incidence of retinopathy was 18%")).toBeNull();
    expect(quoteOnPage(PAGE, "was 18%")).toBeNull();
    expect(quoteOnPage(PAGE, "  ")).toBeNull();
  });
});

describe("evidenceEntry", () => {
  it("quotes the passage with its PDF page and puts the note on its own line", () => {
    expect(evidenceEntry("Only two hospitals were included.", 4)).toBe('"Only two hospitals were included." (PDF page 4)');
    expect(evidenceEntry("Only two hospitals were included.", 4, { note: "  limits\ngeneralisability ", ocr: true }))
      .toBe('"Only two hospitals were included." (PDF page 4, OCR text: check against the page)\nNote: limits generalisability');
  });
});

describe("appendEntry", () => {
  it("adds after a blank line, never twice, and refuses what would not fit", () => {
    expect(appendEntry(undefined, "A")).toBe("A");
    expect(appendEntry("Cohort.", "B")).toBe("Cohort.\n\nB");
    expect(appendEntry("Cohort.\n\nB", "B")).toBe("Cohort.\n\nB");
    expect(appendEntry("x".repeat(10), "y".repeat(5), 16)).toBeNull();
    expect(appendEntry("x".repeat(9), "y".repeat(5), 16)).toBe(`${"x".repeat(9)}\n\n${"y".repeat(5)}`);
  });
});

describe("COMPARE_TO_EVIDENCE", () => {
  it("puts every comparison row in an evidence column", () => {
    const cols = new Set<string>(EVIDENCE_COLUMNS.map((c) => c.id));
    for (const f of COMPARE_FIELDS) expect(cols.has(COMPARE_TO_EVIDENCE[f.id])).toBe(true);
  });
});
