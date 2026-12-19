import { describe, expect, it } from "vitest";
import { getChecklist } from "@/lib/checklists/data";
import { buildReportingUser, markFor, reportingText, verifyReporting } from "../reporting";
import type { Doc, DocNode } from "../doc";

const t = (text: string): DocNode => ({ type: "text", text });
const p = (text: string): DocNode => ({ type: "paragraph", content: [t(text)] });
const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });

const DOC: Doc = {
  type: "doc",
  content: [
    p("Prevalence of retinopathy of prematurity in Kampala: a cross-sectional study"),
    h("Introduction"),
    p("Retinopathy of prematurity is a leading cause of childhood blindness in East Africa."),
    h("Methods"),
    h("Setting", 2),
    p("The study took place in two neonatal units in Kampala between March and October 2025."),
    h("Statistical analysis", 2),
    p("Prevalence was estimated with a 95% confidence interval."),
  ],
};
const STROBE = getChecklist("strobe")!;

describe("reporting check", () => {
  it("sends every item and each top-level section once", () => {
    const text = reportingText(DOC);
    expect(text.startsWith("Prevalence of retinopathy")).toBe(true);
    expect(text).toContain("## Methods\nSetting\nThe study took place");
    expect(text.match(/two neonatal units/g)).toHaveLength(1);
    const user = buildReportingUser(STROBE, "ROP study", text);
    expect(user).toContain("1. [Title and abstract]");
    expect(user).toContain("22. [Other information] Funding");
  });

  it("trusts only quotes found in the text, places them under the deepest heading, and fills items it skipped", () => {
    const r = verifyReporting({ items: [
      { key: "5", status: "reported", quote: "two neonatal units in Kampala between March and October 2025", note: "In Setting." },
      { key: "12.", status: "partly", quote: "estimated with a 95% confidence interval", note: "Add how missing data were handled." },
      { key: "10", status: "reported", quote: "We calculated a sample of 300 infants", note: "In Methods." },
      { key: "19", status: "missing", quote: "ignored", note: "Add a limitations paragraph." },
      { key: "5", status: "missing", quote: null, note: "A duplicate, ignored." },
      { key: "99", status: "reported", quote: null, note: "Not an item." },
    ] }, STROBE, DOC);
    const by = new Map(r.items.map((i) => [i.key, i]));
    expect(r.items).toHaveLength(STROBE.items.length);
    expect(by.get("5")).toMatchObject({ status: "reported", where: "Setting" });
    expect(by.get("12")).toMatchObject({ status: "partly", where: "Statistical analysis" });
    expect(by.get("10")).toMatchObject({ status: "unsure", quote: null });
    expect(by.get("19")).toMatchObject({ status: "missing", quote: null });
    expect(by.get("1")?.status).toBe("unsure");
    expect(r.counts.reported + r.counts.partly + r.counts.missing + r.counts.unsure + r.counts.not_applicable).toBe(STROBE.items.length);
  });

  it("saves partly as unsure on the checklist, with the note saying what to add", () => {
    expect(markFor({ key: "12", section: "Methods", topic: "x", status: "partly", note: "Add how missing data were handled.", quote: "q", where: "Statistical analysis" }))
      .toEqual({ status: "unsure", location: "Statistical analysis", note: "Manuscript check: Add how missing data were handled." });
    expect(markFor({ key: "19", section: "Discussion", topic: "x", status: "missing", note: "Add it.", quote: null, where: null }).status).toBe("missing");
  });
});
