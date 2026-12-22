import type { DocNode } from "./doc";

// Parts of a dissertation or report built from the project (plan PR 43). Pure, so the same text is placed every time.

const t = (text: string): DocNode[] => (text ? [{ type: "text", text }] : []);
const para = (text: string, bold = false): DocNode => ({ type: "paragraph", content: text ? [{ type: "text", text, ...(bold ? { marks: [{ type: "bold" }] } : {}) }] : [] });
const cell = (type: "tableHeader" | "tableCell", text: string): DocNode => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [{ type: "paragraph", content: t(text) }] });
const table = (head: string[], rows: string[][]): DocNode => ({
  type: "table",
  content: [{ type: "tableRow", content: head.map((h) => cell("tableHeader", h)) }, ...rows.map((r) => ({ type: "tableRow", content: r.map((c) => cell("tableCell", c)) }))],
});
const date = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const CATEGORY: Record<string, string> = {
  eligibility: "Eligibility", intervention: "Intervention", data_collection: "Data collection", consent: "Consent", sample_size: "Sample size",
  timeline: "Timeline", analysis: "Analysis", other: "Other",
};

/**
 * What the end-of-study (final) report holds, as part of the document: planned against actual sample size, then the amendments and
 * the deviations recorded in the project, each as a table. The person then explains them in their own words.
 */
export function amendmentsAndDeviations(input: {
  plannedSampleSize: number | null; enrolled: number | null; protocolVersion: number | null;
  amendments: { reason: string; created_at: string }[];
  deviations: { category: string; description: string; occurred_at: string; impact_assessment: string | null }[];
}): DocNode[] {
  const out: DocNode[] = [];
  const size = [
    input.plannedSampleSize ? `The protocol${input.protocolVersion ? ` (version ${input.protocolVersion})` : ""} planned a sample size of ${input.plannedSampleSize}.` : "",
    input.enrolled ? `${input.enrolled} participants were enrolled.` : "",
  ].filter(Boolean).join(" ");
  if (size) out.push(para(size));
  if (input.amendments.length) {
    out.push(para("Amendments", true), table(["Date", "Reason"], input.amendments.slice(0, 200).map((a) => [date(a.created_at), a.reason.slice(0, 2000)])));
  }
  if (input.deviations.length) {
    out.push(para("Deviations from the protocol", true), table(["Date", "Category", "What happened", "Impact"],
      input.deviations.slice(0, 300).map((d) => [date(d.occurred_at), CATEGORY[d.category] ?? d.category, d.description.slice(0, 2000), (d.impact_assessment ?? "").slice(0, 2000)])));
  }
  if (!input.amendments.length && !input.deviations.length) out.push(para("No amendments or deviations from the protocol were recorded."));
  return out;
}

/** The heading for one objective's results: "Specific objective 1: To determine ...". */
export function objectiveHeading(label: string, description: string): DocNode {
  return { type: "heading", attrs: { level: 2 }, content: t(`${label}: ${description}`.replace(/\s+/g, " ").trim().slice(0, 300)) };
}
