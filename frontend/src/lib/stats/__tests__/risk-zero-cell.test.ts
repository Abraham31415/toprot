// Regression: a 2x2 table with a zero cell. The 0.5 (Haldane-Anscombe) correction is for the ratio measures only; analyzeExposure
// used to apply it to the risks, the risk difference, the attributable fraction and the NNT too. With a = 0 of 20 exposed and c = 5 of 20
// unexposed, the risks are by definition 0/20 = 0 and 5/20 = 0.25, so RD = -0.25 and NNT = 4 (Rothman, Greenland & Lash, Modern
// Epidemiology 3rd ed., ch. 4: RD = a/(a+b) - c/(c+d)). The Wald CI for RD uses the same uncorrected risks.
import { describe, expect, it } from "vitest";
import { analyzeExposure } from "@/lib/stats/epi";

describe("risk measures for a table with a zero cell", () => {
  const r = analyzeExposure({ a: 0, b: 20, c: 5, d: 15 });
  it("reports the observed risks", () => {
    expect(r.riskExposed).toBe(0);
    expect(r.riskUnexposed).toBeCloseTo(0.25, 10);
  });
  it("reports the observed risk difference and NNT", () => {
    expect(r.rd).toBeCloseTo(-0.25, 10);
    expect(r.nnt).toBeCloseTo(4, 10);
  });
  it("keeps the 0.5 correction for the odds ratio and relative risk", () => {
    expect(r.corrected).toBe(true);
    expect(r.or).toBeCloseTo((0.5 * 15.5) / (20.5 * 5.5), 10);
    expect(r.rr).toBeCloseTo((0.5 / 21) / (5.5 / 21), 10);
    expect(Number.isFinite(r.orCi.upper)).toBe(true);
  });
  it("uses observed counts for the RD interval and the attributable fractions", () => {
    const se = Math.sqrt(0.25 * 0.75 / 20);
    expect(r.rdCi.lower).toBeCloseTo(-0.25 - 1.959963984540054 * se, 8);
    expect(r.afe).toBeNaN(); // the exposed risk is 0
    expect(r.paf).toBeCloseTo((5 / 40 - 0.25) / (5 / 40), 10);
  });
  it("leaves a table without zero cells unchanged", () => {
    const t = analyzeExposure({ a: 10, b: 20, c: 5, d: 40 });
    expect(t.corrected).toBe(false);
    expect(t.rd).toBeCloseTo(10 / 30 - 5 / 45, 12);
    const pe = 30 / 75; // Levin's formula with the sample exposure prevalence
    expect(t.paf).toBeCloseTo((pe * (t.rr - 1)) / (1 + pe * (t.rr - 1)), 12);
  });
});
