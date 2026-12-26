import { describe, expect, it } from "vitest";
import { meanSdFromMedian, sdFromCi, sdFromSe } from "../convert";

// Expected values from metafor 4.4-0 for R: conv.fivenum(min, q1, median, q3, max, n, test = FALSE) (its default luo/wan/shi
// methods), and sqrt(n) * (upper - lower) / (2 * qt(0.975, n - 1)) for a confidence interval.
const R = [
  { in: { q1: 12, median: 15, q3: 20, n: 40 }, mean: 15.70975, sd: 6.15143921183537 },
  { in: { min: 3, median: 15, max: 45, n: 40 }, mean: 16.808553138330367, sd: 9.738653019740021 },
  { in: { min: 3, q1: 12, median: 15, q3: 20, max: 45, n: 40 }, mean: 16.698928311958952, sd: 8.338461891569281 },
  { in: { min: 0.5, q1: 1.1, median: 1.8, q3: 2.9, max: 7.2, n: 12 }, mean: 2.424830463798121, sd: 1.920956543611724 },
  { in: { min: 10, median: 22, max: 60, n: 250 }, mean: 22.777608796758244, sd: 8.905177147065118 },
  { in: { q1: 101, median: 110, q3: 118, n: 8 }, mean: 109.62562500000001, sd: 15.189630721287235 },
];

describe("mean and SD from a median", () => {
  for (const [i, c] of R.entries()) {
    it(`matches metafor's conv.fivenum, case ${i + 1}`, () => {
      const r = meanSdFromMedian(c.in);
      expect(r.mean).toBeCloseTo(c.mean, 9);
      expect(r.sd).toBeCloseTo(c.sd, 9);
    });
  }
  it("refuses values out of order or missing", () => {
    expect(() => meanSdFromMedian({ median: 15, n: 40 })).toThrow(/quartiles/);
    expect(() => meanSdFromMedian({ q1: 20, median: 15, q3: 25, n: 40 })).toThrow(/in order/);
    expect(() => meanSdFromMedian({ q1: 10, median: 15, q3: 20, n: 2 })).toThrow(/at least 3/);
  });
});

describe("SD from a standard error or a confidence interval", () => {
  it("multiplies a standard error by the square root of n", () => {
    expect(sdFromSe(0.5, 64)).toBe(4);
  });
  it("uses the t distribution on n - 1 degrees of freedom", () => {
    expect(sdFromCi(8, 12, 25)).toBeCloseTo(4.845199, 6);
    expect(sdFromCi(4.1, 5.2, 100)).toBeCloseTo(2.771874, 6);
    expect(() => sdFromCi(12, 8, 25)).toThrow();
  });
});
