import { describe, expect, it } from "vitest";
import { amendmentsAndDeviations, objectiveHeading } from "../report-sections";
import { buildTemplateDoc, getTemplate, isReportTemplate, TEMPLATES } from "../templates";
import { reportsResults } from "../protocol-template";
import { validateDoc, type DocNode } from "../doc";
import { loadReportProtocol } from "../protocol-snapshot";
import { PATHWAYS } from "@/lib/protocol/pathways";

const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("|");

describe("report templates", () => {
  it("exist for every pathway's report and report results", () => {
    for (const p of Object.values(PATHWAYS)) if (p.report) { expect(TEMPLATES.some((t) => t.id === p.report)).toBe(true); expect(isReportTemplate(p.report)).toBe(true); expect(reportsResults(p.report)).toBe(true); }
    expect(isReportTemplate("original_article")).toBe(false);
  });
  it("have an amendments section and build valid documents", () => {
    for (const id of ["thesis", "dissertation", "review_report", "study_report"] as const) {
      const titles = getTemplate(id).sections.map((s) => s.title);
      expect(titles.some((t) => /amendments|changes to the analysis plan/i.test(t))).toBe(true);
      expect(() => validateDoc(buildTemplateDoc(id))).not.toThrow();
    }
  });
});

describe("amendments and deviations", () => {
  it("lists planned against enrolled, then each table", () => {
    const nodes = amendmentsAndDeviations({
      plannedSampleSize: 348, enrolled: 330, protocolVersion: 2,
      amendments: [{ reason: "Added a second site", created_at: "2026-03-02T10:00:00Z" }],
      deviations: [{ category: "eligibility", description: "One participant aged 17 enrolled", occurred_at: "2026-04-01", impact_assessment: "Excluded from analysis" }],
    });
    expect(plain(nodes[0])).toBe("The protocol (version 2) planned a sample size of 348. 330 participants were enrolled.");
    expect(nodes.map((n) => n.type)).toEqual(["paragraph", "paragraph", "table", "paragraph", "table"]);
    expect(plain(nodes[2])).toContain("2 Mar 2026|Added a second site");
    expect(plain(nodes[4])).toContain("Eligibility|One participant aged 17 enrolled|Excluded from analysis");
    expect(() => validateDoc({ type: "doc", content: nodes })).not.toThrow();
  });
  it("says so when nothing was recorded", () => {
    expect(amendmentsAndDeviations({ plannedSampleSize: null, enrolled: null, protocolVersion: null, amendments: [], deviations: [] }).map(plain)).toEqual(["No amendments or deviations from the protocol were recorded."]);
  });
  it("heads each objective's results with its label", () => {
    expect(plain(objectiveHeading("Specific objective 1", "To determine the  prevalence of cataract"))).toBe("Specific objective 1: To determine the prevalence of cataract");
  });
});

// A stand-in for the Supabase client: protocol versions filtered the way loadReportProtocol asks.
function fakeClient(versions: Record<string, unknown>[]) {
  const from = (table: string) => {
    const filters: ((r: Record<string, unknown>) => boolean)[] = [];
    let one = false;
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
      in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return q; },
      not: (k: string) => { filters.push((r) => r[k] != null); return q; },
      order: () => q, limit: () => q,
      maybeSingle: () => { one = true; return q; },
      then: (res: (v: unknown) => unknown) => {
        const rows = table === "protocol_versions" ? versions.filter((r) => filters.every((f) => f(r))).sort((a, b) => Number(b.version_number) - Number(a.version_number)) : [];
        return Promise.resolve({ data: one ? rows[0] ?? null : rows, error: null }).then(res);
      },
    };
    return q;
  };
  return { from } as never;
}

describe("the protocol a report is written from", () => {
  const v = (n: number, status: string, rec: string | null = null) => ({ id: `v${n}`, study_id: "S", version_number: n, status, rec_approved_on: rec, study_design: "Cross-sectional" });
  it("is the newest REC-approved version, then the newest locked one, then the draft", async () => {
    expect((await loadReportProtocol(fakeClient([v(1, "superseded", "2026-01-01"), v(2, "registered"), v(3, "draft")]), "S"))).toMatchObject({ versionId: "v1", basis: "approved" });
    expect((await loadReportProtocol(fakeClient([v(1, "superseded"), v(2, "registered"), v(3, "draft")]), "S"))).toMatchObject({ versionId: "v2", basis: "registered" });
    expect((await loadReportProtocol(fakeClient([v(1, "draft")]), "S"))).toMatchObject({ versionId: "v1", basis: "draft" });
    expect(await loadReportProtocol(fakeClient([]), "S")).toBeNull();
  });
});
