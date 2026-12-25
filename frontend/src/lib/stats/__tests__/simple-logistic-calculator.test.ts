// Regression: the free "Simple Logistic Regression" calculator (lib/stats/tests.ts logisticRegression) refused predictors whose
// intercept is far from zero, e.g. calendar year. Reference: statsmodels 0.15.0 Logit on the same data:
// params [-460.8264044192495, 0.2285527964478936], bse [169.49400424785446, 0.08404338906878715], LR p 0.0027313828168090888.
import { describe, expect, it } from "vitest";
import { logisticRegression } from "@/lib/stats/tests";
import { logistic } from "@/lib/datastudio/engine/regression";

const year = [2010, 2010, 2010, 2011, 2011, 2011, 2012, 2012, 2012, 2013, 2013, 2013, 2014, 2014, 2014, 2015, 2015, 2015, 2016, 2016, 2016, 2017, 2017, 2017, 2018, 2018, 2018, 2019, 2019, 2019, 2020, 2020, 2020, 2021, 2021, 2021, 2022, 2022, 2022, 2023, 2023, 2023, 2024, 2024, 2024];
const y = [1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1];

describe("simple logistic regression with calendar year as the predictor", () => {
  it("Data Studio's logistic fits it (control)", () => {
    const m = logistic(year.map((x) => [1, x]), y);
    expect(m.beta[1]).toBeCloseTo(0.2285527964478936, 5);
  });
  it("the calculator fits it too instead of reporting separation", () => {
    const r = logisticRegression(year, y);
    expect(r.slope).toBeCloseTo(0.2285527964478936, 5);
    expect(r.seSlope).toBeCloseTo(0.08404338906878715, 5);
    expect(r.lrP).toBeCloseTo(0.0027313828168090888, 6);
  });
  it("still reports separation, whatever the scale of x", () => {
    expect(() => logisticRegression([1, 2, 3, 4, 5, 6], [0, 0, 0, 1, 1, 1])).toThrow(/separation/);
    expect(() => logisticRegression([2001, 2002, 2003, 2004, 2005, 2006], [0, 0, 0, 1, 1, 1])).toThrow(/separation/);
    expect(() => logisticRegression([1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 1, 0, 1, 1])).not.toThrow();
  });
});
