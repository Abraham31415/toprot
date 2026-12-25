// Regression: the rank check in symInverse made the intercept look aliased next to a large-scale predictor. Poisson GLM with HIV
// viral load (copies/mL, 1e3 to 1e6) as a predictor. Reference: statsmodels 0.15.0 GLM(Poisson) on the same data: params [0.1432688747580877, -9.082056151004342e-08], bse [0.15234394384615568, 5.689819512760684e-07].
import { describe, expect, it } from "vitest";
import { fitGlm } from "@/lib/datastudio/engine/glm";
import { symInverse } from "@/lib/datastudio/engine/linalg";

const X = [[1.0, 2431.0], [1.0, 31465.0], [1.0, 63752.0], [1.0, 1219.0], [1.0, 2778.0], [1.0, 609022.0], [1.0, 1627.0], [1.0, 2451.0], [1.0, 699818.0], [1.0, 73392.0], [1.0, 12793.0], [1.0, 34211.0], [1.0, 97393.0], [1.0, 6698.0], [1.0, 2594.0], [1.0, 231270.0], [1.0, 102585.0], [1.0, 34447.0], [1.0, 281974.0], [1.0, 44384.0], [1.0, 876478.0], [1.0, 4107.0], [1.0, 45834.0], [1.0, 28241.0], [1.0, 11477.0], [1.0, 59537.0], [1.0, 5080.0], [1.0, 255040.0], [1.0, 399945.0], [1.0, 2434.0], [1.0, 25190.0], [1.0, 6783.0], [1.0, 1776.0], [1.0, 487341.0], [1.0, 19492.0], [1.0, 2774.0], [1.0, 104734.0], [1.0, 4042.0], [1.0, 506166.0], [1.0, 4482.0], [1.0, 1257.0], [1.0, 4002.0], [1.0, 10895.0], [1.0, 25511.0], [1.0, 522881.0], [1.0, 123618.0], [1.0, 10422.0], [1.0, 1124.0], [1.0, 3016.0], [1.0, 975681.0]];
const y = [2, 0, 2, 1, 0, 0, 2, 1, 0, 2, 1, 0, 0, 0, 3, 1, 3, 1, 0, 0, 1, 3, 3, 1, 3, 0, 1, 1, 1, 0, 2, 1, 1, 0, 0, 2, 1, 0, 1, 1, 0, 4, 2, 1, 4, 1, 0, 1, 0, 2];

describe("Poisson regression with a predictor in the hundreds of thousands", () => {
  it("fits instead of reporting collinearity", () => {
    const m = fitGlm(X, y, { family: "poisson" });
    expect(m.beta[0]).toBeCloseTo(0.1432688747580877, 5);
    expect(m.beta[1] * 1e6).toBeCloseTo(-0.09082056151004342, 4);
    expect(m.coefs[0].se).toBeCloseTo(0.15234394384615568, 5);
  });
});

describe("symInverse rank check after Jacobi scaling", () => {
  it("inverts a well-conditioned matrix with very different column scales", () => {
    const A = [[50, 5e6], [5e6, 1e12]];
    const { inv, aliased } = symInverse(A);
    expect(aliased).toEqual([]);
    const id = A.map((r) => [0, 1].map((j) => r[0] * inv[0][j] + r[1] * inv[1][j]));
    expect(id[0][0]).toBeCloseTo(1, 8); expect(id[1][1]).toBeCloseTo(1, 8); expect(Math.abs(id[0][1])).toBeLessThan(1e-8);
  });
  it("still reports an exactly collinear or empty column as aliased", () => {
    // Column 2 = 2 x column 1 (X = [1, x, 2x]); column 3 is all zero.
    const X = [[1, 1e5, 2e5, 0], [1, 2e5, 4e5, 0], [1, 4e5, 8e5, 0], [1, 7e5, 1.4e6, 0]];
    const A = [0, 1, 2, 3].map((a) => [0, 1, 2, 3].map((b) => X.reduce((s, r) => s + r[a] * r[b], 0)));
    expect(symInverse(A).aliased).toEqual([2, 3]);
  });
});
