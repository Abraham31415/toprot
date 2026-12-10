import { publicSlugFor } from "../aliases";
import { describe, expect, it } from "vitest";
import { ALL_TOOLS, CALCULATORS, CATEGORIES, getCalculator, toolHref } from "../registry";
import { parseCountTable, parseGrid, parseList, parseNumbers, serializeGrid } from "../helpers";

const defaults = (slug: string) => {
  const t = getCalculator(slug)!;
  return Object.fromEntries(t.fields.map((f) => [f.id, f.default]));
};

const runWith = (slug: string, over: Record<string, string> = {}) => {
  const t = getCalculator(slug)!;
  const raw = { ...defaults(slug), ...over };
  const parsed = parseNumbers(t.fields, raw);
  if ("error" in parsed) return { error: parsed.error };
  return t.run(parsed.n, raw);
};

describe("tool registry", () => {
  it("has unique slugs, known categories and complete methodology for every calculator", () => {
    const slugs = ALL_TOOLS.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const t of ALL_TOOLS) expect(cats.has(t.category)).toBe(true);
    for (const c of CALCULATORS) {
      expect(c.references.length, c.slug).toBeGreaterThan(0);
      expect(c.assumptions.length, c.slug).toBeGreaterThan(0);
      expect(c.limitations.length, c.slug).toBeGreaterThan(0);
      expect(c.formula.length, c.slug).toBeGreaterThan(10);
      expect(c.keywords.length, c.slug).toBeGreaterThan(0);
    }
  });

  it("covers every category and links non-calculator entries honestly", () => {
    for (const cat of CATEGORIES) expect(ALL_TOOLS.some((t) => t.category === cat.id), cat.id).toBe(true);
    for (const t of ALL_TOOLS.filter((x) => x.kind === "planned")) expect(toolHref(t)).toBeNull();
    for (const t of ALL_TOOLS.filter((x) => x.kind === "calculator")) expect(toolHref(t)).toBe(`/tools/${publicSlugFor(t.slug)}`);
  });

  it("every calculator runs on its default inputs without error and explains itself", () => {
    for (const c of CALCULATORS) {
      const r = runWith(c.slug);
      expect(r.error, `${c.slug}: ${r.error}`).toBeUndefined();
      expect(r.headline?.value, c.slug).toBeTruthy();
      expect(r.methods, c.slug).toBeTruthy();
      expect(JSON.stringify(r), c.slug).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("sample size tools show working steps", () => {
    for (const c of CALCULATORS.filter((x) => x.category === "sample-size")) {
      const r = runWith(c.slug);
      expect(r.steps?.length, c.slug).toBeGreaterThan(0);
    }
  });
});

describe("input validation", () => {
  it("rejects blank, non-numeric and out-of-range fields with the field name", () => {
    const t = getCalculator("sample-size-proportion")!;
    const base = defaults("sample-size-proportion");
    expect(parseNumbers(t.fields, { ...base, p: "" })).toEqual({ error: "Expected proportion is required." });
    expect(parseNumbers(t.fields, { ...base, p: "abc" })).toEqual({ error: "Expected proportion must be a number." });
    expect(parseNumbers(t.fields, { ...base, p: "1.5" })).toEqual({ error: "Expected proportion must be at most 0.999." });
    expect(parseNumbers(t.fields, { ...base, d: "0" })).toEqual({ error: "Margin of error (absolute) must be at least 0.001." });
  });

  it("only validates fields that are visible", () => {
    const t = getCalculator("sample-size-cluster-trial")!;
    const base = { ...defaults("sample-size-cluster-trial"), outcome: "mean", p1: "", p2: "" };
    expect("error" in parseNumbers(t.fields, base)).toBe(false);
  });

  it("parseList reports the offending token and too-few values", () => {
    expect(parseList("1 2 x", "Values")).toBe('Values: "x" is not a number.');
    expect(parseList("5", "Values")).toBe("Values needs at least 2 values.");
    expect(parseList("1, 2;3\n4", "Values")).toEqual([1, 2, 3, 4]);
  });

  it("data tools return friendly errors for bad data", () => {
    expect(runWith("paired-t-test", { x: "1 2 3", y: "1 2" }).error).toMatch(/same number of values/);
    expect(runWith("two-sample-t-test", { x: "1 2 3", y: "a b" }).error).toMatch(/not a number/);
    expect(runWith("one-way-anova", { groups: "1 2 3\n4 5 6" }).error).toMatch(/at least three groups/);
    expect(runWith("simple-logistic-regression", { x: "1 2 3 4 5 6", y: "0 0 0 1 1 1" }).error).toMatch(/separation/);
    expect(runWith("chi-square-test", { table: "-1\t10\n15\t25" }).error).toMatch(/Row 1, column 1: counts must be whole numbers/);
    expect(runWith("epidemiology-2x2-table", { a: "0", b: "0" }).error).toMatch(/at least one observation/);
    expect(runWith("sample-size-proportion", { nonresponse: "0.99" }).error).toMatch(/at most 0.95/);
  });
});

describe("headline results on known inputs", () => {
  it("single proportion defaults give 385", () => {
    expect(runWith("sample-size-proportion").headline?.value).toBe("385");
  });
  it("two means defaults (delta 5, SD 10) give 63 per group, 126 total", () => {
    expect(runWith("sample-size-two-means").headline?.value).toBe("126");
  });
  it("nonresponse adjustment divides rather than multiplies: 300 at 10% -> 334", () => {
    expect(runWith("nonresponse-adjustment").headline?.value).toBe("334");
  });
  it("finite population correction 384 in 1000 -> 278", () => {
    expect(runWith("finite-population-correction").headline?.value).toBe("278");
  });
  it("2x2 defaults report RR 2 and OR 2.667", () => {
    const r = runWith("epidemiology-2x2-table");
    expect(r.headline?.value).toMatch(/^2 \(/);
    expect(r.rows?.find(([k]) => k === "Odds ratio")?.[1]).toMatch(/^2\.667/);
  });
  it("diagnostic table gives sensitivity 90% and specificity 85%", () => {
    expect(runWith("diagnostic-test-calculator").headline?.value).toBe("90.0% / 85.0%");
  });
  it("missing-data summary counts NA, blanks and complete cases", () => {
    const r = runWith("missing-data-summary");
    expect(r.headline?.value).toBe("3 of 5 (60.0%)");
    expect(r.table?.rows.find((row) => row[0] === "age")?.[1]).toBe("1");
    expect(r.table?.rows.find((row) => row[0] === "hb")?.[1]).toBe("1");
  });
  it("cumulative incidence and incidence rate", () => {
    expect(runWith("prevalence-calculator").headline?.value).toBe("8.40%");
    expect(runWith("incidence-rate-calculator").headline?.value).toBe("3.529");
  });
});

describe("chi-square calculator", () => {
  // Reference values from SciPy 1.13 (scipy.stats.chi2_contingency, chisquare, chi2.sf / chi2.isf) and statsmodels
  // (Table.standardized_resids) for the adjusted residuals.
  const row = (r: { rows?: [string, string][] }, k: string) => r.rows?.find(([key]) => key === k)?.[1];

  it("runs a 2 x 2 table by default, matching Pearson's chi-square", () => {
    const r = runWith("chi-square-test");
    expect(r.headline?.value).toBe("0.0007");
    expect(row(r, "Chi-square")).toBe("11.4286");
    expect(r.table?.rows[0]).toEqual(["Row 1", "22.5 (+3.38)", "17.5 (-3.38)"]);
    expect(r.methods).toContain("2 x 2 table");
  });

  it("runs a larger table with adjusted residuals and the right degrees of freedom", () => {
    const r = runWith("chi-square-test", { table: "10\t20\t30\n20\t15\t12" });
    expect(row(r, "Chi-square")).toBe("10.335");
    expect(row(r, "Degrees of freedom")).toBe("2");
    expect(r.headline?.value).toBe("0.0057");
    expect(r.table?.head).toEqual(["Expected (adjusted residual)", "Column 1", "Column 2", "Column 3"]);
    expect(r.table?.rows[0].slice(1).map((c) => c.split(" ")[1])).toEqual(["(-2.96)", "(+0.16)", "(+2.57)"]);
  });

  it("ignores Yates for tables larger than 2 x 2 and says so", () => {
    const r = runWith("chi-square-test", { table: "10\t20\t30\n20\t15\t12", yates: "yes" });
    expect(row(r, "Correction")).toBe("None");
    expect(r.notes?.join(" ")).toMatch(/applies only to 2 x 2 tables/);
  });

  it("warns when too many expected counts are small", () => {
    const r = runWith("chi-square-test", { table: "1\t2\t9\n2\t1\t8\n3\t1\t20" });
    expect(r.notes?.[0]).toMatch(/cells have an expected count below 5/);
  });

  it("names the cell, row or column that is wrong", () => {
    expect(runWith("chi-square-test", { table: "30\t\n15\t25" }).error).toMatch(/Row 1, column 2 is empty/);
    expect(runWith("chi-square-test", { table: "30\t10\n0\t0" }).error).toMatch(/Row 2 has no observations/);
    expect(runWith("chi-square-test", { table: "0\t10\n0\t25" }).error).toMatch(/Column 1 has no observations/);
    expect(runWith("chi-square-test", { table: "30\t10" }).error).toMatch(/at least 2 rows and 2 columns/);
  });

  it("tests goodness of fit against equal or stated proportions", () => {
    const eq = runWith("chi-square-test", { mode: "gof", observed: "18 22 30 30" });
    expect(row(eq, "Chi-square")).toBe("4.32");
    expect(eq.headline?.value).toBe("0.2289");
    const custom = runWith("chi-square-test", { mode: "gof", observed: "44 36 20", expected: "50 30 20" });
    expect(row(custom, "Chi-square")).toBe("1.92");
    expect(custom.headline?.value).toBe("0.3829");
    expect(custom.notes?.[0]).toMatch(/add up to 100/);
    expect(runWith("chi-square-test", { mode: "gof", observed: "44 36 20", expected: "0.5 0.5" }).error).toMatch(/one expected value per category/);
  });

  it("gives the p-value and critical values for a statistic", () => {
    const r = runWith("chi-square-test", { mode: "stat", stat: "7.5", df: "3" });
    expect(r.headline?.value).toBe("0.0576");
    expect(row(r, "Critical value, alpha = 0.05")).toBe("7.815");
    expect(row(r, "Critical value, alpha = 0.01")).toBe("11.345");
    expect(runWith("chi-square-test", { mode: "stat", stat: "3", df: "2.5" }).error).toMatch(/whole number/);
  });

  it("only checks the inputs of the chosen test", () => {
    expect(runWith("chi-square-test", { mode: "stat", table: "", observed: "" }).error).toBeUndefined();
    expect(runWith("chi-square-test", { mode: "gof", stat: "", df: "" }).error).toBeUndefined();
  });

  it("reads grids typed with spaces or pasted with tabs, keeping empty cells in place", () => {
    expect(parseGrid("1 2 3\n4,5,6\n")).toEqual([["1", "2", "3"], ["4", "5", "6"]]);
    expect(parseGrid("1\t\t3\r\n4\t5\t6\r\n")).toEqual([["1", "", "3"], ["4", "5", "6"]]);
    expect(parseGrid(serializeGrid([["", "2"], ["3", ""]]))).toEqual([["", "2"], ["3", ""]]);
    const lim = { minRows: 2, maxRows: 3, minCols: 2, maxCols: 3 };
    expect(parseCountTable("1 2\n3 4", lim)).toEqual([[1, 2], [3, 4]]);
    expect(parseCountTable("1 2 3 4\n1 2 3 4", lim)).toMatch(/at most 3 rows and 3 columns/);
    expect(parseCountTable("1 2.5\n3 4", lim)).toMatch(/Row 1, column 2: counts must be whole numbers/);
  });
});

describe("two-group sample sizes with dropout", () => {
  it("shows the dropout-adjusted total as the main result, matching the table", () => {
    const cases: [string, Record<string, string>, string][] = [
      ["sample-size-two-proportions", { nonresponse: "0.1" }, "338"],
      ["sample-size-two-means", { nonresponse: "0.1" }, "140"],
      ["sample-size-cohort", { nonresponse: "0.15" }, "470"],
    ];
    for (const [slug, over, total] of cases) {
      const r = runWith(slug, over);
      if ("error" in r && r.error) throw new Error(r.error);
      expect(r.headline?.value, slug).toBe(total);
      expect(r.rows?.find(([label]) => label === "Total")?.[1], slug).toBe(total);
      expect(r.steps?.at(-1), slug).toContain(`total = ${total}`);
    }
  });

  it("leaves the result unchanged when no dropout is entered", () => {
    expect(runWith("sample-size-two-proportions").headline?.value).toBe("304");
    expect(runWith("sample-size-cohort").headline?.value).toBe("398");
    expect(runWith("sample-size-two-proportions").steps?.some((s) => s.startsWith("Nonresponse"))).toBe(false);
  });

  it("says in the cohort methods text that the numbers allow for dropout", () => {
    expect(runWith("sample-size-cohort", { nonresponse: "0.15" }).methods).toContain("235 exposed and 235 unexposed participants after allowing for 15% nonresponse");
  });
});
