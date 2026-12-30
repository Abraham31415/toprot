import { describe, expect, it } from "vitest";
import metafor from "@/lib/datastudio/__tests__/metafor-reference.json";
import { normalizeDoi } from "@/lib/refs/model";
import { FOUND, SAVED, SAVED_ITEM, TOTALS } from "../demo/search";
import { TRIALS, demoPooled } from "../demo/trials";
import { citedAs } from "../demo/writing";

// The pictures on the feature pages come from the app's own code. These two also use facts from outside: published trials and a real search.

describe("the meta-analysis on the Features page", () => {
  const bcg = metafor.bcg_RR;

  it("uses the published trials, as the metafor package has them", () => {
    expect(TRIALS.map((t) => t[0])).toEqual(bcg.data.study);
    for (const [k, column] of (["ai", "bi", "ci", "di"] as const).entries()) expect(TRIALS.map((t) => t[k + 1]), column).toEqual(bcg.data[column]);
  });

  it("shows the pooled result that metafor gives", () => {
    const fit = bcg.fits.find((f) => f.method === "REML")!, { keyResults, charts } = demoPooled();
    for (const [shown, expected] of [[keyResults.estimate, fit.est], [keyResults.ci_lower, fit.ci_lb], [keyResults.ci_upper, fit.ci_ub]]) expect(Number(shown)).toBeCloseTo(Math.exp(Number(expected)), 5);
    expect(charts[0].kind).toBe("forest");
  });
});

describe("the search on the Features page", () => {
  it("shows papers with their own identifiers, each found in a database that was searched", () => {
    expect(new Set(FOUND.map((w) => w.doi)).size).toBe(FOUND.length);
    for (const w of FOUND) {
      expect(normalizeDoi(w.doi), w.title).toBe(w.doi);
      expect(w.foundIn.length, w.title).toBeGreaterThan(0);
      for (const s of w.foundIn) expect(TOTALS[s], `${w.title}: ${s}`).toBeGreaterThan(0);
    }
  });

  it("cites the saved paper as each style writes it", () => {
    expect(FOUND).toContain(SAVED);
    expect(citedAs(SAVED_ITEM, "apa")).toMatchObject({ label: "(Junghans &#38; Crewther, 2003)" });
    expect(citedAs(SAVED_ITEM, "elsevier-vancouver")).toMatchObject({ label: "[1]" });
  });
});
