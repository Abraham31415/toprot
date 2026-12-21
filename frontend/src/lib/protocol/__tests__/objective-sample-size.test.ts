import { describe, expect, it } from "vitest";
import {
  adjustStudy, cleanObjectiveSizes, computeObjective, formulaMismatches, objectiveSizeMethodPhrase, objectiveSizeText, sizedObjectives,
  splitTotal, studySize, suggestMethod, type ObjectiveSizes,
} from "../objective-sample-size";

const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
const R0 = "00000000-0000-4000-8000-000000000000";
const objectives = [
  { ref: R0, objective_type: "primary" as const, description: "To study eye disease in diabetes" },
  { ref: R1, objective_type: "secondary" as const, description: "To determine the prevalence of retinopathy" },
  { ref: R2, objective_type: "secondary" as const, description: "To determine factors associated with retinopathy" },
];
const n = (calc: Parameters<typeof computeObjective>[0]) => {
  const r = computeObjective(calc);
  if (!r?.ok) throw new Error("no result");
  return r.n;
};

describe("computeObjective", () => {
  // Reference values from the textbook formulas the protocol builder's server engine (service/app/sample_size.py) uses.
  it("matches the textbook formulas", () => {
    expect(n({ method: "single_proportion", inputs: { p: 0.5, d: 0.05, conf: 0.95 } })).toBe(385);
    expect(n({ method: "single_mean", inputs: { sd: 10, d: 2, conf: 0.95 } })).toBe(97);
    expect(n({ method: "paired_means", inputs: { delta: 3, sd: 8, conf: 0.95, power: 0.8 } })).toBe(56);
    expect(n({ method: "correlation", inputs: { r: 0.3, conf: 0.95, power: 0.8 } })).toBe(85);
  });
  it("gives the total of both groups for comparisons", () => {
    // 63 per group for a difference of 5 with SD 10, 95% confidence and 80% power.
    expect(n({ method: "two_means", inputs: { delta: 5, sd: 10, conf: 0.95, power: 0.8, ratio: 1 } })).toBeGreaterThanOrEqual(126);
    expect(n({ method: "two_means", inputs: { delta: 5, sd: 10, conf: 0.95, power: 0.8, ratio: 1 } })).toBeLessThanOrEqual(128);
  });
  it("fills missing inputs with defaults and returns nothing for no calculation", () => {
    expect(n({ method: "single_proportion", inputs: {} })).toBe(385);
    expect(computeObjective({ method: "none", inputs: {}, reason: "descriptive" })).toBeNull();
  });
  it("reports impossible inputs instead of a number", () => {
    expect(computeObjective({ method: "correlation", inputs: { r: 0 } })?.ok).toBe(false);
  });
});

describe("adjustStudy", () => {
  it("applies the design effect, then the population, then non-response", () => {
    expect(adjustStudy(385, { nonresponse: 0.1, deff: 1, population: 0 }).n).toBe(428);
    expect(adjustStudy(385, { nonresponse: 0, deff: 2, population: 0 }).n).toBe(770);
    // 385 / (1 + 384 / 1000) = 278.2, then 10% non-response: 309.1.
    expect(adjustStudy(385, { nonresponse: 0.1, deff: 1, population: 1000 }).n).toBe(310);
  });
});

describe("studySize", () => {
  const data: ObjectiveSizes = {
    calcs: {
      [R1]: { method: "single_proportion", inputs: { p: 0.5, d: 0.05, conf: 0.95 } },
      [R2]: { method: "single_proportion", inputs: { p: 0.3, d: 0.05, conf: 0.95 } },
    },
    adjust: { nonresponse: 0.1, deff: 1, population: 0 },
  };
  it("sizes the specific objectives and lets the largest set the study's size", () => {
    const s = studySize(objectives, data);
    expect(s.rows.map((r) => r.label)).toEqual(["Specific objective 1", "Specific objective 2"]);
    expect(s.largest).toMatchObject({ ref: R1, n: 385 });
    expect(s.rows.find((r) => r.largest)?.ref).toBe(R1);
    expect(s.final?.n).toBe(428);
  });
  it("uses the general objective when there are no specific ones", () => {
    expect(sizedObjectives([objectives[0]]).map((o) => o.label)).toEqual(["General objective"]);
  });
  it("has no size while no objective has a result", () => {
    expect(studySize(objectives, { calcs: { [R1]: { method: "none", inputs: {} } }, adjust: data.adjust }).final).toBeNull();
  });
});

describe("cleanObjectiveSizes", () => {
  it("keeps known methods, inputs and valid refs only", () => {
    const c = cleanObjectiveSizes({
      calcs: { [R1]: { method: "single_proportion", inputs: { p: 0.2, junk: 5, d: "x" } }, "not-a-ref": { method: "single_mean" }, [R2]: { method: "magic" } },
      adjust: { nonresponse: 2, deff: 1.5, population: 500.4 },
    });
    expect(c.calcs).toEqual({ [R1]: { method: "single_proportion", inputs: { p: 0.2 } } });
    expect(c.adjust).toEqual({ nonresponse: 0.1, deff: 1.5, population: 500 });
  });
  it("keeps a reason only for no calculation", () => {
    expect(cleanObjectiveSizes({ calcs: { [R1]: { method: "none", reason: "  describes   participants " } } }).calcs[R1]).toEqual({ method: "none", inputs: {}, reason: "describes participants" });
    expect(cleanObjectiveSizes(null).calcs).toEqual({});
  });
});

describe("suggestMethod", () => {
  it("reads the objective and its planned analysis", () => {
    expect(suggestMethod({ objective: "To determine the prevalence of glaucoma" })).toBe("single_proportion");
    expect(suggestMethod({ objective: "To determine factors associated with glaucoma", analysis: "Logistic regression" })).toBe("odds_ratio");
    expect(suggestMethod({ objective: "To determine factors associated with glaucoma", design: "Prospective cohort" })).toBe("cohort_rr");
    expect(suggestMethod({ objective: "To compare mean IOP between groups", outcomeType: "continuous" })).toBe("two_means");
    expect(suggestMethod({ objective: "To assess the accuracy of a smartphone test", analysis: "Sensitivity and specificity" })).toBe("diagnostic");
    expect(suggestMethod({ objective: "To describe the sociodemographic characteristics of participants" })).toBe("none");
  });
});

describe("formulaMismatches", () => {
  it("flags a formula that does not fit the planned analysis", () => {
    const data = cleanObjectiveSizes({ calcs: { [R2]: { method: "single_proportion", inputs: {} } } });
    expect(formulaMismatches(objectives, data, [{ objective_ref: R2, outcome: "", exposure: "", method: "Logistic regression" }]))
      .toEqual([{ label: "Specific objective 2", method: "Single proportion (prevalence)", analysis: "Logistic regression" }]);
    expect(formulaMismatches(objectives, data, [{ objective_ref: R2, outcome: "", exposure: "", method: "Descriptive statistics" }])).toEqual([]);
  });
});

describe("splitTotal", () => {
  it("shares a total exactly, equally or by expected numbers", () => {
    expect(splitTotal(428, [1, 1, 1])).toEqual([143, 143, 142]);
    expect(splitTotal(100, [300, 100])).toEqual([75, 25]);
    expect(splitTotal(10, [0, 0])).toEqual([5, 5]);
    expect(splitTotal(7, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(7);
  });
});

describe("protocol text", () => {
  const raw = {
    calcs: {
      [R1]: { method: "single_proportion", inputs: { p: 0.5, d: 0.05, conf: 0.95 } },
      [R2]: { method: "none", inputs: {}, reason: "it uses the same participants" },
    },
    adjust: { nonresponse: 0.1, deff: 1, population: 0 },
  };
  it("lists each objective's calculation and which sets the size", () => {
    const t = objectiveSizeText(objectives, raw)!;
    expect(t.lines[0]).toBe("Specific objective 1 (To determine the prevalence of retinopathy): single proportion (prevalence) formula (Cochran 1977), with expected proportion 0.5, margin of error 0.05, confidence level 95%, giving 385 participants.");
    expect(t.lines[1]).toBe("Specific objective 2 (To determine factors associated with retinopathy): no sample size calculation is needed, because it uses the same participants.");
    expect(t.summary).toBe("Specific objective 1 needs the largest sample, 385 participants, and sets the study's sample size. Allowing for 10% non-response, the study will recruit 428 participants.");
    expect(objectiveSizeText(objectives, {})).toBeNull();
  });
  it("names the method for documents that state one", () => {
    expect(objectiveSizeMethodPhrase(objectives, raw)).toBe("the single proportion (prevalence) formula (Cochran 1977) for specific objective 1, allowing for 10% non-response");
    expect(objectiveSizeMethodPhrase(objectives, {})).toBeNull();
  });
});
