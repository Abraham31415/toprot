import { describe, expect, it } from "vitest";
import { planTitle, shortPlanName } from "../plan-name";

describe("plan names from the database", () => {
  it("shows the product's name as ToProt, whichever way the row spells it", () => {
    expect(planTitle("Toprot Pro")).toBe("ToProt Pro");
    expect(planTitle("ToProt Advanced")).toBe("ToProt Advanced");
    expect(planTitle("Free")).toBe("Free");
    expect(planTitle("your plan")).toBe("your plan");
  });
  it("drops the product's name for buttons, in both spellings", () => {
    expect(["Toprot Pro", "ToProt Pro", "Pro"].map(shortPlanName)).toEqual(["Pro", "Pro", "Pro"]);
    expect(["Toprot Teams", "ToProt Teams", "Free"].map(shortPlanName)).toEqual(["Teams", "Teams", "Free"]);
  });
});
