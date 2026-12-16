import { describe, expect, it } from "vitest";
import type { Catalog, PlanView } from "../catalog";
import { annualSaving, comparisonTable, limitsByPlan, offeredOnPricing, planCards, sizeText, teamTerms, type LimitsByPlan } from "../plan-display";

// The catalog as the final configuration migration (20261128090000) seeds it. The database test (plans-final.db.test.ts) checks the
// database holds these values; this test checks what the pricing and billing pages show for them.
const plan = (p: Partial<PlanView> & Pick<PlanView, "key" | "name">): PlanView => ({
  tagline: "", isPaid: true, monthlyCredits: 0, introCredits: 0, maxProjects: null, aiFeatures: [], bullets: [], prices: [], annualPrices: [], active: true, audience: "individual", sort: 0, ...p,
});
const FREE_AI = ["protocol_review", "assistant_light", "assistant_standard"];
const PAID_AI = [...FREE_AI, "assistant_deep", "pdf_qa", "pdf_compare", "data_analyst"];
const catalog: Catalog = {
  plans: [
    plan({ key: "free", name: "Free", isPaid: false, introCredits: 150, maxProjects: 3, aiFeatures: FREE_AI, sort: 0 }),
    plan({ key: "pro", name: "Toprot Pro", monthlyCredits: 2000, maxProjects: 25, aiFeatures: PAID_AI, prices: [{ currency: "USD", amount: 7.99 }], annualPrices: [{ currency: "USD", amount: 79.9 }], sort: 1 }),
    plan({ key: "advanced", name: "Toprot Advanced", monthlyCredits: 5000, maxProjects: 50, aiFeatures: PAID_AI, prices: [{ currency: "USD", amount: 15.99 }], active: false, sort: 2 }),
    plan({ key: "team", name: "Toprot Teams", monthlyCredits: 7500, maxProjects: null, aiFeatures: PAID_AI, prices: [{ currency: "USD", amount: 25 }], active: false, audience: "team", sort: 3 }),
  ],
  packs: [
    { key: "credits_2000", name: "2,000", credits: 2000, expiryDays: 365, prices: [{ currency: "USD", amount: 4.99 }] },
    { key: "credits_5000", name: "5,000", credits: 5000, expiryDays: 365, prices: [{ currency: "USD", amount: 9.99 }] },
    { key: "credits_10000", name: "10,000", credits: 10000, expiryDays: 365, prices: [{ currency: "USD", amount: 16.99 }] },
  ],
  currencies: ["USD"],
  seatPrices: [{ currency: "USD", amount: 6 }],
};
const team = teamTerms([{ key: "team_base_paid_seats", value_num: 3 }, { key: "team_seat_monthly_credits", value_num: 2000 }]);
// Data Studio limits as ds_plan_limits holds them after the account-storage migration (20261202090000).
const MB = 1048576, GB = 1073741824;
const limits: LimitsByPlan = {
  free: { max_datasets_per_project: 3, max_rows: 5000, max_columns: 100, max_upload_bytes: 5 * MB, max_project_storage_bytes: 25 * MB, max_account_storage_bytes: 250 * MB, max_analyses_per_day: 60, exports: ["csv"], can_combine: false },
  pro: { max_datasets_per_project: 25, max_rows: 100000, max_columns: 500, max_upload_bytes: 25 * MB, max_project_storage_bytes: 500 * MB, max_account_storage_bytes: 5 * GB, max_analyses_per_day: 600, exports: ["csv", "svg", "png", "python"], can_combine: true },
  advanced: { max_datasets_per_project: 50, max_rows: 250000, max_columns: 1000, max_upload_bytes: 50 * MB, max_project_storage_bytes: GB, max_account_storage_bytes: 20 * GB, max_analyses_per_day: 1500, exports: ["csv", "svg", "png", "python"], can_combine: true },
  team: { max_datasets_per_project: 50, max_rows: 250000, max_columns: 1000, max_upload_bytes: 50 * MB, max_project_storage_bytes: 2 * GB, max_account_storage_bytes: 50 * GB, max_analyses_per_day: 3000, exports: ["csv", "svg", "png", "python"], can_combine: true },
};

describe("pricing display", () => {
  it("shows the four plans in order with their prices, credits, renewal terms and project limits", () => {
    const cards = planCards(catalog, team);
    expect(cards.map((c) => c.key)).toEqual(["free", "pro", "advanced", "team"]);
    const [free, pro, adv, tm] = cards;
    expect(free).toMatchObject({ price: "US$0.00", period: "forever", credits: "150 one-time introductory AI credits", projects: "Up to 3 projects" });
    expect(free.renewal).toMatch(/once per account and do not reset/);
    expect(pro).toMatchObject({ price: "US$7.99", period: "per month", credits: "2,000 AI credits each month", projects: "Up to 25 projects", purchasable: true });
    expect(adv).toMatchObject({ price: "US$15.99", credits: "5,000 AI credits each month", projects: "Up to 50 projects", purchasable: false });
    expect(tm).toMatchObject({ price: "US$25.00", period: "per month for 3 seats", projects: "Unlimited team projects (fair use)", purchasable: false, audience: "team" });
    expect(tm.credits).toBe("7,500 shared AI credits each month, plus 2,000 for each extra paid seat");
    expect(tm.seats).toBe("Extra seats US$6.00 per seat per month");
    expect(tm.collaboration).toMatch(/Shared projects, datasets and reports, team workspaces, role-based permissions and team administration/);
    for (const c of [pro, adv]) expect(c.renewal).toMatch(/reset each month.*do not roll over/);
    expect(tm.renewal).toMatch(/unused ones expire at the end of the period/);
  });

  it("describes Data Studio access from the statistical entitlements", () => {
    const [free, pro, adv, tm] = planCards(catalog, team);
    expect(free.statistics).toMatch(/Essential descriptive and common inferential/);
    expect(pro.statistics).toMatch(/reliability, Bland-Altman agreement, bootstrapping/);
    expect(adv.statistics).toMatch(/survival analysis, Cox regression, Mantel-Haenszel and PCA/);
    expect(tm.statistics).toBe(adv.statistics);
  });

  it("builds the comparison table with every plan as a column and short values", () => {
    const t = comparisonTable(catalog, team);
    expect(t.columns).toEqual(["Free", "Toprot Pro", "Toprot Advanced", "Toprot Teams"]);
    expect(t.columnNotes).toEqual(["Free", "US$7.99 a month", "US$15.99 a month", "US$25.00 a month"]);
    const row = (label: string) => t.rows.find((r) => r.label === label)!.values;
    expect(row("Monthly price")).toEqual(["Free", "US$7.99", "US$15.99", "US$25.00 for 3 seats"]);
    expect(row("Annual price")).toEqual([false, "US$79.90", false, false]);
    expect(row("Seats")).toEqual(["1", "1", "1", "3 included"]);
    expect(row("Extra seats")).toEqual([false, false, false, "US$6.00 a month each"]);
    expect(row("AI credits")).toEqual(["150 one-time", "2,000 a month", "5,000 a month", "7,500 a month, shared"]);
    expect(row("Credits per extra seat")).toEqual([false, false, false, "2,000 a month"]);
    expect(row("Extra credit packs")).toEqual([false, true, true, true]);
    expect(row("Paper comparison")).toEqual([false, true, true, true]);
    expect(row("Projects")).toEqual(["3", "25", "50", "Unlimited (fair use)"]);
    expect(row("Cox proportional hazards")).toEqual([false, false, true, true]);
    expect(row("Bland-Altman agreement")).toEqual([false, true, true, true]);
    expect(row("Team workspaces and role-based permissions")).toEqual([false, false, false, true]);
    // The long tier summaries are replaced by a method count.
    expect(t.rows.some((r) => r.label.startsWith("Every implemented method"))).toBe(false);
    const counts = row("Statistical methods").map((v) => Number(String(v).replace(/,/g, "")));
    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
    expect(counts[3]).toBe(counts[2]);
    for (const r of t.rows) expect(r.values).toHaveLength(4);
    // Without Data Studio limits the data rows are left out rather than guessed.
    expect(t.rows.some((r) => r.label === "Rows per dataset")).toBe(false);
  });

  it("adds the Data Studio limits to the table, the figures and the plan lists", () => {
    const t = comparisonTable(catalog, team, { limits });
    const row = (label: string) => t.rows.find((r) => r.label === label)!.values;
    expect(row("Rows per dataset")).toEqual(["5,000", "100,000", "250,000", "250,000"]);
    expect(row("Upload size")).toEqual(["5 MB", "25 MB", "50 MB", "50 MB"]);
    expect(row("Storage per project")).toEqual(["25 MB", "500 MB", "1 GB", "2 GB"]);
    expect(row("Total storage")).toEqual(["250 MB", "5 GB", "20 GB", "50 GB, shared"]);
    expect(row("Exports")).toEqual(["CSV", "CSV, SVG, PNG, Python", "CSV, SVG, PNG, Python", "CSV, SVG, PNG, Python"]);
    expect(row("Merge and append datasets")).toEqual([false, true, true, true]);

    const [free, pro, adv, tm] = planCards(catalog, team, { limits });
    expect(free.figures.map((f) => f.label)).toEqual(["AI credits to start", "projects", "statistical methods", "rows per dataset"]);
    expect(pro.figures[0]).toEqual({ value: "2,000", label: "AI credits a month" });
    expect(tm.figures.slice(0, 3)).toEqual([{ value: "7,500", label: "shared AI credits a month" }, { value: "3", label: "seats included" }, { value: "Unlimited", label: "team projects" }]);

    expect(free.buildsOn).toBeNull();
    expect(free.adds).toEqual(["All research calculators", "References, citations and literature search", "AI research assistant and protocol review", "Descriptive statistics, t-tests, chi-square, ANOVA and correlation"]);
    expect(pro.buildsOn).toBe("Free");
    expect(pro.adds).toEqual([
      "Deep research mode, PDF questions and paper comparison", "AI analyst for Data Studio results", "Regression, ROC, diagnostic accuracy, reliability and agreement",
      "SVG, PNG and Python exports", "Merge and append datasets", "Uploads up to 25 MB and 5 GB of storage", "Top up with extra AI credit packs",
    ]);
    expect(adv.adds).toEqual(["Survival analysis, Cox regression, Mantel-Haenszel and PCA", "Uploads up to 50 MB and 20 GB of storage"]);
    expect(tm.buildsOn).toBe("Toprot Advanced");
    expect(tm.adds).toContain("Team workspaces and role-based permissions");
    expect(tm.adds).toContain("50 GB of shared storage");
    // Teams has the same statistics as Advanced, so it does not repeat them.
    expect(tm.adds.some((a) => a.includes("Survival"))).toBe(false);
  });

  it("builds on the plan before it among the plans shown", () => {
    const shown = planCards(catalog, team, { visible: offeredOnPricing });
    expect(shown.map((c) => c.key)).toEqual(["free", "pro"]);
    // With Advanced hidden, Teams would build on Pro and list the advanced statistics itself.
    const withTeam = planCards(catalog, team, { visible: (p) => p.key !== "advanced" });
    const tm = withTeam.find((c) => c.key === "team")!;
    expect(tm.buildsOn).toBe("Toprot Pro");
    expect(tm.adds).toContain("Survival analysis, Cox regression, Mantel-Haenszel and PCA");
  });

  it("describes the annual saving from the prices", () => {
    expect(annualSaving(7.99, 79.9)).toBe("2 months free");
    expect(annualSaving(10, 100)).toBe("2 months free");
    expect(annualSaving(10, 110)).toBe("1 month free");
    expect(annualSaving(10, 105)).toBe("Save 12%");
    expect(annualSaving(10, 120)).toBeNull();
    expect(annualSaving(null, 100)).toBeNull();
    expect(annualSaving(10, null)).toBeNull();
  });

  it("reads Data Studio limit rows and skips incomplete ones", () => {
    const rows = [
      { plan_key: "pro", max_datasets_per_project: 25, max_rows: "100000", max_columns: 500, max_upload_bytes: 26214400, max_project_storage_bytes: 524288000, max_account_storage_bytes: 5368709120, max_analyses_per_day: 600, exports: ["csv", "svg"], can_combine: true },
      { plan_key: "free", max_datasets_per_project: 3, max_rows: null, max_columns: 100, max_upload_bytes: 5242880, max_project_storage_bytes: 26214400, max_account_storage_bytes: 262144000, max_analyses_per_day: 60, exports: ["csv"], can_combine: false },
      { plan_key: "enterprise", max_rows: 1 },
    ];
    const l = limitsByPlan(rows);
    expect(Object.keys(l)).toEqual(["pro"]);
    expect(l.pro).toMatchObject({ max_rows: 100000, exports: ["csv", "svg"], can_combine: true });
    expect(sizeText(1073741824)).toBe("1 GB");
    expect(sizeText(1610612736)).toBe("1.5 GB");
    expect(sizeText(26214400)).toBe("25 MB");
  });

  it("falls back to the configured Team terms when settings cannot be read", () => {
    expect(teamTerms(null)).toEqual({ baseSeats: 3, seatCredits: 2000 });
  });
});
