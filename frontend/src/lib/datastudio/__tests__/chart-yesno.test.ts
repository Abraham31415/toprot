import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Chart } from "@/components/datastudio/chart";
import { buildChart, CHART_KINDS } from "../chart-builder";
import { CHART_SYSTEM, readChart, type RawChart } from "../chart-ai";
import { ANALYSE_SYSTEM, FOLLOW_UP_RULES } from "../analyse/send";
import { runAnalysis } from "../engine/run";
import type { ChartData } from "../engine/common";
import type { Dataset, Variable } from "../types";

// Wilson 95% intervals from statsmodels 0.15 proportion_confint(x, n, method="wilson"), times 100.
const WILSON: Record<string, [number, number, number]> = {
  "2/3": [66.66666666666667, 20.76596008020477, 93.85080552796038],
  "1/2": [50, 9.453120573423067, 90.54687942657694],
  "1/1": [100, 20.65493143772374, 100],
};
const close = (got: number, want: number) => expect(Math.abs(got - want), `got ${got}, want ${want}`).toBeLessThan(1e-9);
const YN = { "0": "No", "1": "Yes" };
const V = (name: string, over: Partial<Variable> = {}): Variable => ({ name, type: "string", measure: "nominal", ...over });
const d: Dataset = {
  variables: [V("dx_red", { type: "numeric", label: "Redness", valueLabels: YN }), V("dx_pain", { label: "Pain" }), V("arm", { label: "Study arm" }), V("age", { type: "numeric", measure: "scale", label: "Age (years)" })],
  columns: [[1, 0, 1, null], ["Yes", "No", "Not examined", "Yes"], ["a", "a", "b", "b"], [30, 41, 52, 63]],
};
type Prev = Extract<ChartData, { kind: "prevalence" }>;
const cellIs = (c: Prev["groups"][number]["cells"][number], key: string) => { const [p, lo, hi] = WILSON[key]; expect(`${c!.yes}/${c!.n}`).toBe(key); close(c!.pct, p); close(c!.lo, lo); close(c!.hi, hi); };

describe("several yes/no variables in one chart", () => {
  it("gives the percentage with each and its Wilson interval, overall", () => {
    const c = buildChart({ kind: "yesno", variables: ["dx_red", "dx_pain"] }, d) as Prev;
    expect(c.kind).toBe("prevalence");
    expect(c.items).toEqual(["Redness", "Pain"]);
    expect(c.groups.map((g) => g.name)).toEqual(["All"]);
    cellIs(c.groups[0].cells[0], "2/3");
    cellIs(c.groups[0].cells[1], "2/3");
    expect(c.display).toBe("dots");
  });
  it("splits by a group, named by its label", () => {
    const c = buildChart({ kind: "yesno", variables: ["dx_red", "dx_pain"], group: "arm", display: "heatmap" }, d) as Prev;
    expect(c.title).toBe("Percentage with each, by Study arm");
    expect(c.groups.map((g) => g.name)).toEqual(["a (n = 2)", "b (n = 2)"]);
    cellIs(c.groups[0].cells[0], "1/2");
    cellIs(c.groups[1].cells[0], "1/1");
    cellIs(c.groups[1].cells[1], "1/1");
    expect(c.display).toBe("heatmap");
  });
  it("matches the findings table, whose figure is now this chart", () => {
    const r = runAnalysis("findings_table", { variables: ["dx_red", "dx_pain"], by: "arm" }, d).result;
    const fig = r.charts[0] as Prev;
    expect(fig.kind).toBe("prevalence");
    expect(fig.groups).toEqual((buildChart({ kind: "yesno", variables: ["dx_red", "dx_pain"], group: "arm" }, d) as Prev).groups);
  });
  it("refuses a variable that is not yes or no, by its label", () => {
    expect(() => buildChart({ kind: "yesno", variables: ["age"] }, d)).toThrow(/Age \(years\)" is not a yes\/no variable/);
    expect(() => buildChart({ kind: "yesno", variables: [] }, d)).toThrow(/Choose one or more/);
  });
  it("draws as dots, bars and a heatmap, taller for more rows", () => {
    for (const display of ["dots", "bars", "heatmap"] as const) {
      const c = buildChart({ kind: "yesno", variables: ["dx_red", "dx_pain"], group: "arm", display }, d);
      const svg = renderToStaticMarkup(createElement(Chart, { chart: c }));
      expect(svg).toContain("Redness");
      expect(svg).not.toContain("NaN");
      if (display === "heatmap") expect(svg).toContain("50.0%"); else expect(svg).toContain("a (n = 2)");
    }
    const many: Prev = { kind: "prevalence", title: "t", display: "dots", xLabel: "x", items: Array.from({ length: 30 }, (_, i) => `Finding ${i}`), groups: [{ name: "All", cells: Array.from({ length: 30 }, () => ({ pct: 10, lo: 5, hi: 20, yes: 1, n: 10 })) }] };
    const h = Number(/viewBox="0 0 \d+ (\d+)"/.exec(renderToStaticMarkup(createElement(Chart, { chart: many })))![1]);
    expect(h).toBeGreaterThan(600);
  });
});

describe("charts use variable labels", () => {
  it("titles and axes read the label, not the column name", () => {
    expect(buildChart({ kind: "bar", x: "arm", group: "dx_pain", stat: "percent" }, d).title).toBe("Study arm by Pain");
    expect(buildChart({ kind: "histogram", x: "age" }, d).title).toBe("Distribution of Age (years)");
    const b = buildChart({ kind: "box", y: "age", group: "arm" }, d);
    expect([b.title, b.kind === "box" && b.yLabel]).toEqual(["Age (years) by Study arm", "Age (years)"]);
  });
});

describe("AI picks the chart that fits", () => {
  const raw = (over: Partial<RawChart>): RawChart => ({ kind: "yesno", x: "", y: "", group: "", variables: [], stat: "", fit: false, display: "", reason: "r", ...over });
  it("reads a yes/no chart AI chose", () => {
    const c = readChart(raw({ variables: ["dx_red", "dx_pain"], group: "arm" }), d);
    expect(c.ok && c.spec).toEqual({ kind: "yesno", variables: ["dx_red", "dx_pain"], group: "arm", display: "dots" });
    const bad = readChart(raw({ variables: ["nope"] }), d);
    expect(!bad.ok && bad.error).toMatch(/no column called "nope"/);
  });
  it("is told about it everywhere it picks a chart", () => {
    expect(CHART_KINDS.some((k) => k.kind === "yesno")).toBe(true);
    for (const text of [CHART_SYSTEM, ANALYSE_SYSTEM]) { expect(text).toContain("Several yes/no variables"); expect(text).toContain("never a weaker one"); }
    expect(FOLLOW_UP_RULES).toContain("asks for a chart");
    expect(FOLLOW_UP_RULES).not.toContain("figures is empty");
  });
});
