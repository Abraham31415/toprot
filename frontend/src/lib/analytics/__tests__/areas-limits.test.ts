import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AREAS, AREA_LABELS, isArea, workspaceArea } from "../areas";
import { LIMIT_KEYS, LIMIT_LABELS, limitKeyFor } from "../limits";
import { limitUse, stageLabel, usageLabel } from "@/lib/admin/insights";

const SQL = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270325090000_admin_insights.sql"), "utf8");
const listIn = (name: "area" | "limit") => {
  const m = SQL.match(new RegExp(`p_kind = '${name}' and p_key = any \\(array\\[([^\\]]+)\\]`));
  return (m?.[1] ?? "").match(/'([a-z_]+)'/g)!.map((x) => x.slice(1, -1)).sort();
};

describe("workspace areas", () => {
  it("maps workspace pages to their area", () => {
    expect(workspaceArea("/dashboard")).toBe("dashboard");
    expect(workspaceArea("/studies")).toBe("projects");
    expect(workspaceArea("/studies/0b8e0d3e-1111-4222-8333-444455556666")).toBe("projects");
    expect(workspaceArea("/studies/x/protocol")).toBe("protocol");
    expect(workspaceArea("/studies/x/risk-of-bias")).toBe("systematic_review");
    expect(workspaceArea("/studies/x/questionnaires")).toBe("questionnaires");
    expect(workspaceArea("/studies/x/questionnaires/y/collectors")).toBe("data_collection");
    expect(workspaceArea("/studies/x/data?tab=1")).toBe("data_studio");
    expect(workspaceArea("/studies/x/review")).toBe("supervision");
    expect(workspaceArea("/studies/x/something-new")).toBe("projects");
    expect(workspaceArea("/library/abc")).toBe("library");
    expect(workspaceArea("/ai-usage")).toBe("billing");
  });

  it("leaves public pages, admin pages and junk alone", () => {
    for (const p of ["/", "/pricing", "/tools/sample-size", "/literature", "/admin/users", "/api/e", "//evil.com", "studies", 5, null]) expect(workspaceArea(p)).toBeNull();
  });

  it("has a label for each area, and the database accepts exactly the same names", () => {
    for (const a of AREAS) expect(AREA_LABELS[a]).toBeTruthy();
    expect(listIn("area")).toEqual([...AREAS].sort());
    expect(isArea("protocol")).toBe(true);
    expect(isArea("/protocol")).toBe(false);
  });
});

describe("plan limits", () => {
  it("recognises each refusal code and nothing else", () => {
    expect(limitKeyFor("plan_project_limit")).toBe("projects");
    expect(limitKeyFor('new row violates: pdf_quota_exceeded')).toBe("pdf_library");
    expect(limitKeyFor("insufficient_credits")).toBe("ai_credits");
    expect(limitKeyFor("storage_full")).toBe("storage");
    expect(limitKeyFor("ds_dataset_limit")).toBe("datasets");
    expect(limitKeyFor("rate_limited")).toBeNull();
    expect(limitKeyFor("form_not_found")).toBeNull();
    expect(limitKeyFor(undefined)).toBeNull();
  });

  it("has a label for each limit, and the database accepts exactly the same keys", () => {
    for (const k of LIMIT_KEYS) expect(LIMIT_LABELS[k]).toBeTruthy();
    expect(listIn("limit")).toEqual([...LIMIT_KEYS].sort());
  });
});

describe("admin insight labels", () => {
  it("describes use against a limit in plain words", () => {
    expect(limitUse({ key: "projects", used: 3, max: 3, state: "at" })).toBe("3 of 3");
    expect(limitUse({ key: "open_forms", used: 2, max: null, state: "ok" })).toBe("2 (no limit)");
    expect(limitUse({ key: "storage", used: 5 * 1048576, max: 250 * 1048576, state: "ok" })).toBe("5 MB of 250 MB");
    expect(limitUse({ key: "ai_credits", used: 140, max: 150, left: 10, state: "near" })).toBe("10 credits left of 150 this period");
    expect(stageLabel("execution")).toBe("Research execution");
    expect(stageLabel(null)).toBe("No project yet");
    expect(usageLabel("library")).toBe("PDFs added to the library");
  });
});
