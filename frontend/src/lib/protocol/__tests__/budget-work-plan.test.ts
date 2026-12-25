import { describe, expect, it } from "vitest";
import { budgetRows, budgetTotal, cleanBudget, lineTotal } from "../budget";
import { cleanWorkPlan, monthOf, workPlanTable } from "../work-plan";
import { cleanExtraAppendices } from "../extra-appendices";
import { appendExtraAppendices } from "@/lib/writing/protocol-document";
import { buildBlockContent, contentText, protocolBlockNode } from "@/lib/writing/protocol-blocks";
import { buildTemplateDoc, getTemplate } from "@/lib/writing/templates";
import { numberTables } from "@/lib/writing/numbering";
import { validateDoc, type DocNode } from "@/lib/writing/doc";

const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");

describe("budget", () => {
  it("keeps clean lines, reads numbers written with commas, and drops empty ones", () => {
    const b = cleanBudget({ currency: " UGX ", items: [{ item: "Transport", quantity: "169", unit_cost: "10,000", category: "Participant compensation" }, { item: "" }, { item: "Printing", unit_cost: -5 }], notes: " Why. ", evil: 1 });
    expect(b).toEqual({ currency: "UGX", items: [{ category: "Participant compensation", item: "Transport", quantity: 169, unit_cost: 10000 }, { item: "Printing", quantity: null, unit_cost: null }], notes: "Why." });
    expect(cleanBudget({ items: [{ item: "" }] }, true).items).toHaveLength(1);
    expect(cleanBudget("x")).toEqual({});
  });

  it("totals lines, groups by category with subtotals, and ends with the grand total", () => {
    const b = cleanBudget({ items: [
      { item: "Stationery", quantity: 1, unit_cost: 50000 },
      { item: "Research assistant", quantity: 2, unit_cost: 300000, category: "Personnel" },
      { item: "Transport refund", quantity: 169, unit_cost: 10000, category: "Participant compensation" },
      { item: "Statistician", unit_cost: 500000, category: "Personnel" },
    ] });
    expect(lineTotal(b.items![1])).toBe(600000);
    expect(lineTotal(b.items![3])).toBe(500000);
    expect(budgetTotal(b)).toBe(50000 + 600000 + 1690000 + 500000);
    const rows = budgetRows(b)!;
    expect(rows.map((r) => r.cells[0])).toEqual(["Stationery", "Personnel", "Research assistant", "Statistician", "Subtotal, personnel", "Participant compensation", "Transport refund", "Subtotal, participant compensation", "Total"]);
    expect(rows.at(-1)).toEqual({ cells: ["Total", "", "", "2,840,000"], bold: true });
    expect(rows[4].cells[3]).toBe("1,100,000");
    expect(budgetRows({})).toBeNull();
  });
});

describe("work plan", () => {
  it("keeps months as YYYY-MM, fills a missing one, and puts a reversed pair right", () => {
    expect(cleanWorkPlan({ activities: [{ activity: " Data collection ", start: "2027-03", end: "2027-01" }, { activity: "Analysis", start: "2027-04" }, { activity: "", start: "2027-01" }, { activity: "Bad", start: "2027-13", end: "x" }] }))
      .toEqual({ activities: [{ activity: "Data collection", start: "2027-01", end: "2027-03" }, { activity: "Analysis", start: "2027-04", end: "2027-04" }, { activity: "Bad", start: "", end: "" }] });
    expect(monthOf("2027-01-04")).toBe("2027-01");
    expect(monthOf(null)).toBe("");
  });

  it("charts a plan month by month, with the year when it crosses one", () => {
    const t = workPlanTable(cleanWorkPlan({ activities: [{ activity: "Ethics", start: "2026-11", end: "2026-12" }, { activity: "Data collection", start: "2027-01", end: "2027-02" }] }))!;
    expect(t.headers).toEqual(["Activity", "Nov 26", "Dec 26", "Jan 27", "Feb 27"]);
    expect(t.rows).toEqual([["Ethics", "■", "■", "", ""], ["Data collection", "", "", "■", "■"]]);
    const one = workPlanTable(cleanWorkPlan({ activities: [{ activity: "A", start: "2027-01", end: "2027-03" }] }))!;
    expect(one.headers).toEqual(["Activity", "Jan", "Feb", "Mar"]);
  });

  it("lists dates instead for a plan longer than 18 months", () => {
    const t = workPlanTable(cleanWorkPlan({ activities: [{ activity: "Cohort follow-up", start: "2027-01", end: "2028-12" }] }))!;
    expect(t).toEqual({ headers: ["Activity", "Start", "End"], rows: [["Cohort follow-up", "January 2027", "December 2028"]] });
    expect(workPlanTable({})).toBeNull();
  });
});

describe("budget, timeline and further appendices in the protocol document", () => {
  const P = {
    version: 1,
    budget: { currency: "UGX", items: [{ item: "Transport refund", quantity: 169, unit_cost: 10000 }], notes: "Participants are refunded their transport." },
    work_plan: { activities: [{ activity: "Data collection", start: "2027-01", end: "2027-03" }] },
  };

  it("sets the budget and timeline out as titled tables under their appendix headings", () => {
    const titles = getTemplate("protocol").sections.map((s) => s.title);
    expect(titles.filter((t) => t.startsWith("Appendix"))).toEqual([
      "Appendix 1: Consent form", "Appendix 2: Questionnaires", "Appendix 3: Study budget", "Appendix 4: Work plan and timeline", "Appendix 5: Data management plan", "Appendix 6: Analysis plan",
    ]);
    const budget = buildBlockContent("budget", P);
    expect(budget.map((n) => n.type)).toEqual(["paragraph", "table", "paragraph", "paragraph"]);
    expect(plain(budget[1].content![0])).toBe("ItemQuantityUnit cost (UGX)Total (UGX)");
    expect(contentText(budget)).toContain("Budget justification");
    const plan = buildBlockContent("work_plan", P);
    expect(plain(plan[1].content![1])).toBe("Data collection■■■");
    const doc = buildTemplateDoc("protocol", P);
    const fields = doc.content.filter((n) => n.type === "protocolBlock").map((n) => n.attrs?.field);
    expect(fields).toEqual(expect.arrayContaining(["budget", "work_plan"]));
    expect(validateDoc(doc).content.length).toBe(doc.content.length);
    const numbered = numberTables({ type: "doc", content: [protocolBlockNode("budget", P)!, protocolBlockNode("work_plan", P)!] });
    expect(plain(numbered.content[1].content![0])).toBe("Table 2. Work plan and timeline");
    expect(buildBlockContent("budget", { version: 1 })).toEqual([]);
    expect(buildBlockContent("work_plan", { version: 1 })).toEqual([]);
  });

  it("are placed in the research proposal template too", () => {
    const doc = buildTemplateDoc("research_proposal", P);
    expect(doc.content.filter((n) => n.type === "protocolBlock").map((n) => n.attrs?.field)).toEqual(expect.arrayContaining(["budget", "work_plan"]));
  });

  it("adds further appendices after the template's, numbered on", () => {
    const list = cleanExtraAppendices([{ title: " LOCS III ", text: "Grades 1 to 6.\n\nNuclear opalescence." }, { title: "", text: "" }, { title: "", text: "Untitled" }, "x"]);
    expect(list).toEqual([{ title: "LOCS III", text: "Grades 1 to 6.\n\nNuclear opalescence." }, { title: "", text: "Untitled" }]);
    const doc = appendExtraAppendices(buildTemplateDoc("protocol"), list);
    const heads = doc.content.filter((n) => n.type === "heading").map(plain);
    expect(heads.slice(-3)).toEqual(["Appendix 6: Analysis plan", "Appendix 7: LOCS III", "Appendix 8: Further appendix"]);
    expect(doc.content.slice(-4).map(plain)).toEqual(["Grades 1 to 6.", "Nuclear opalescence.", "Appendix 8: Further appendix", "Untitled"]);
    const empty = buildTemplateDoc("protocol");
    expect(appendExtraAppendices(empty, [])).toBe(empty);
  });
});
