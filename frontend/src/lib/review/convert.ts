import { normPpf, tPpf } from "@/lib/stats/dist";

// Means and standard deviations from what papers report instead (Cochrane Handbook 6.5.2): a standard error, a confidence interval,
// or a median with its quartiles and/or range. The median methods are those metafor's conv.fivenum uses by default ("luo/wan/shi"):
// Luo et al. 2018 (Stat Methods Med Res 27:1785) for the mean, Wan et al. 2014 (BMC Med Res Methodol 14:135) and Shi et al. 2020
// (Res Synth Methods 11:641) for the SD. conversions.test.ts checks them against metafor 4.4. Pure, for tests.

export type MeanSd = { mean: number; sd: number; method: string };

const ok = (...x: (number | null | undefined)[]) => x.every((v) => typeof v === "number" && Number.isFinite(v));

/** SD from a standard error of the mean: SD = SE x sqrt(n). */
export function sdFromSe(se: number, n: number): number {
  if (!ok(se, n) || se < 0 || n < 1) throw new Error("Give a standard error of 0 or more and a group size of at least 1.");
  return se * Math.sqrt(n);
}

/**
 * SD from a confidence interval for a group's mean: SD = sqrt(n) x (upper - lower) / (2 x t), with t from the t distribution on
 * n - 1 degrees of freedom (Cochrane Handbook 6.5.2.2; for large groups this is close to 3.92 for a 95% interval).
 */
export function sdFromCi(lower: number, upper: number, n: number, level = 0.95): number {
  if (!ok(lower, upper, n) || upper < lower || n < 2) throw new Error("Give the lower and upper limits (lower first) and a group size of at least 2.");
  return (Math.sqrt(n) * (upper - lower)) / (2 * tPpf(1 - (1 - level) / 2, n - 1));
}

/**
 * Mean and SD from a median with the minimum and maximum (scenario 1), the quartiles (scenario 2), or both (scenario 3), and the group
 * size. Assumes roughly normal data; a strongly skewed distribution is better left as a median, which the review should say.
 */
export function meanSdFromMedian(p: { median: number; n: number; q1?: number | null; q3?: number | null; min?: number | null; max?: number | null }): MeanSd {
  const { median: m, n } = p;
  if (!ok(m, n) || n < 3) throw new Error("Give the median and a group size of at least 3.");
  const hasQ = ok(p.q1, p.q3), hasR = ok(p.min, p.max);
  if (!hasQ && !hasR) throw new Error("Give the quartiles (25th and 75th percentiles), the minimum and maximum, or both.");
  if ((hasQ && !(p.q1! <= m && m <= p.q3!)) || (hasR && !(p.min! <= m && m <= p.max!)) || (hasQ && hasR && !(p.min! <= p.q1! && p.q3! <= p.max!))) {
    throw new Error("The values must be in order: minimum, 25th percentile, median, 75th percentile, maximum.");
  }
  const xi = 2 * normPpf((n - 0.375) / (n + 0.25));
  const eta = 2 * normPpf((0.75 * n - 0.125) / (n + 0.25));
  if (hasQ && hasR) {
    const a = p.min!, b = p.max!, q1 = p.q1!, q3 = p.q3!;
    const w1 = 2.2 / (2.2 + n ** 0.75), w2 = 0.7 - 0.72 / n ** 0.55;
    const mean = w1 * (a + b) / 2 + w2 * (q1 + q3) / 2 + (1 - w1 - w2) * m;
    const w = 1 / (1 + 0.07 * n ** 0.6);
    const sd = w * (b - a) / xi + (1 - w) * (q3 - q1) / eta;
    return { mean, sd, method: "median, quartiles and range (Luo 2018; Shi 2020)" };
  }
  if (hasQ) {
    const q1 = p.q1!, q3 = p.q3!;
    const w = 0.7 + 0.39 / n;
    return { mean: w * (q1 + q3) / 2 + (1 - w) * m, sd: (q3 - q1) / eta, method: "median and quartiles (Luo 2018; Wan 2014)" };
  }
  const a = p.min!, b = p.max!;
  const w = 4 / (4 + n ** 0.75);
  return { mean: w * (a + b) / 2 + (1 - w) * m, sd: (b - a) / xi, method: "median and range (Luo 2018; Wan 2014)" };
}
