import { describe, expect, it } from "vitest";
import { plannedItems } from "../../planned";
import { definitionFor, readiness, readyItem } from "../ready";
import { findings, unlabelledCodes } from "../rules";
import { fillFor, rulesTask } from "../tasks";
import { whatIsSent } from "../send";
import { table } from "./made-up";

// 80 adults: age in years (75 different values), sex, visual impairment as four grades, intraocular pressure, acuity as text, and two
// coded answers with no labels.
const n = 80, at = (xs: unknown[], i: number) => xs[i % xs.length];
const d = table({
  age: { v: { measure: "scale", label: "Age (years)" }, cells: Array.from({ length: n }, (_, i) => 18 + (i * 7) % 75) },
  sex: { v: { label: "Sex" }, cells: Array.from({ length: n }, (_, i) => at(["Female", "Male"], i) as string) },
  vi: { v: { label: "Visual impairment" }, cells: Array.from({ length: n }, (_, i) => at(["None", "Mild", "Moderate", "Severe"], i * 7 % 11) as string) },
  iop: { v: { measure: "scale", label: "Intraocular pressure (mmHg)" }, cells: Array.from({ length: n }, (_, i) => 12 + (i * 13) % 11) },
  va: { v: { label: "Visual acuity" }, cells: Array.from({ length: n }, (_, i) => at(["6/6", "6/18", "CF", "6/60", "HM", "6/9"], i) as string) },
  smoke: { cells: Array.from({ length: n }, (_, i) => at([1, 2, 88], i) as number) },
  alcohol: { cells: Array.from({ length: n }, (_, i) => at([1, 2, 2, 99], i) as number) },
});
const objectives = [
  { ref: "o1", label: "Specific objective 1", short: "Specific 1", description: "To determine the prevalence of visual impairment" },
  { ref: "o2", label: "Specific objective 2", short: "Specific 2", description: "To determine the factors associated with visual impairment" },
  { ref: "o3", label: "Specific objective 3", short: "Specific 3", description: "To compare intraocular pressure by sex" },
  { ref: "o4", label: "Specific objective 4", short: "Specific 4", description: "To describe visual acuity" },
];
const items = plannedItems({
  plan: [
    { objective_ref: "o1", outcome: "vi", exposure: "", method: "", method_id: "frequencies" },
    { objective_ref: "o2", outcome: "vi", exposure: "sex", method: "", method_id: "prevalence_ratios" },
    { objective_ref: "o3", outcome: "iop", exposure: "sex", method: "", method_id: "ttest_ind" },
    { objective_ref: "o3", outcome: "iop", exposure: "age", method: "", method_id: "anova_oneway" },
    { objective_ref: "o4", outcome: "va", exposure: "sex", method: "", method_id: "ttest_ind" },
    { objective_ref: "o4", outcome: "blood_sugar", exposure: "", method: "", method_id: "describe" },
  ],
  columns: d.variables.map((v) => v.name), mappings: [], variableNames: { blood_sugar: "Blood sugar" }, analyses: [], currentVersionId: null,
});
const roles = { exposures: ["sex"], covariates: ["age"] };
const definitions = [
  { term: "Visual impairment", definition: "Presenting visual acuity worse than 6/18 in the better eye (WHO categories mild, moderate, severe)." },
  { term: "Age group", definition: "18 to 39, 40 to 59, and 60 years and above." },
];

describe("ready for each objective", () => {
  it("says which planned analyses can run, under their objectives", () => {
    const r = readiness(d, items, objectives, roles, definitions);
    expect(r.map((o) => [o.title.split(":")[0], o.items.map((i) => i.state)])).toEqual([
      ["Specific 1", ["ready"]], ["Specific 2", ["fix"]], ["Specific 3", ["ready", "fix"]], ["Specific 4", ["fix", "fix"]],
    ]);
  });
  it("names what is wrong and the step that fixes it, following the protocol's definitions", () => {
    const [pr, anova, acuity, gone] = [items[1], items[3], items[4], items[5]].map((it) => readyItem(it, d, roles, definitions));
    expect(pr).toMatchObject({ state: "fix", text: "Visual impairment has 4 answers, and prevalence ratios needs yes or no.", fix: { task: null, column: "vi", fill: "Group the answers of Visual impairment into yes and no, as my protocol defines Visual impairment" } });
    expect(anova).toMatchObject({ text: "Age (years) has too many values to compare groups.", fix: { fill: "Put Age (years) into bands, as my protocol defines Age group", column: "age" } });
    expect(acuity).toMatchObject({ text: "Visual acuity is written as text (6/18, CF), which cannot be used as a number yet.", fix: null });
    expect(gone).toMatchObject({ text: "Blood sugar has no column here.", fix: { task: "protocol" } });
    // Without a definition, bands ask for the protocol's cut-offs.
    expect(readyItem(items[3], d, roles, []).fix?.fill).toBe("Put Age (years) into bands with the cut-offs my protocol uses");
  });
  it("is ready once the outcome is yes or no", () => {
    const yes = table({ ...Object.fromEntries(d.variables.map((v, i) => [v.name, { v, cells: d.columns[i] }])), vi: { v: { label: "Visual impairment" }, cells: Array.from({ length: n }, (_, i) => (i % 3 ? "No" : "Yes")) } });
    expect(readyItem(items[1], yes, roles, definitions)).toMatchObject({ state: "ready", text: "Ready to run." });
  });
  it("finds the definition a column follows", () => {
    expect(definitionFor(["age", "Age (years)"], definitions)?.term).toBe("Age group");
    expect(definitionFor(["vi", "Visual impairment"], definitions)?.term).toBe("Visual impairment");
    expect(definitionFor(["iop", "Intraocular pressure (mmHg)"], definitions)).toBeNull();
  });
});

describe("in Found in your data", () => {
  const protocol = { vars: [], links: [], elsewhere: {}, definitions };
  const f = findings({ dataset: d, skips: [], saved: [], protocol, plan: { items, objectives, roles } }, (t, c) => fillFor(t, d, [], c, definitions));
  it("puts the objectives that are not ready first, with no credits", () => {
    expect(f[0]).toMatchObject({ task: "ready", free: true, text: "4 planned analyses are not ready yet, such as prevalence ratios for Specific 2." });
  });
  it("offers the groups a definition sets, and the labels of coded answers", () => {
    expect(f.find((x) => x.task === "definitions")).toMatchObject({ column: "age", text: "Your protocol defines Age group. Make those groups from Age (years).", fill: "Make the groups my protocol's operational definitions set for Age (years)" });
    expect(unlabelledCodes(d).map((c) => c.name)).toEqual(["smoke", "alcohol"]);
    const codes = findings({ dataset: d, skips: [], saved: [] }, (t, c) => fillFor(t, d, [], c)).find((x) => x.task === "codes");
    expect(codes).toMatchObject({ free: true, text: "2 columns hold codes with no labels, such as smoke. Label them from your questionnaire." });
  });
  it("reads the tasks from the person's own words", () => {
    expect(rulesTask("Is my data ready for each objective?", d)).toBe("ready");
    expect(rulesTask("Add the questionnaire labels and missing codes", d)).toBe("codes");
    expect(rulesTask("Make age groups from the codebook", d)).toBeNull();
  });
});

describe("what is sent for the definitions", () => {
  it("sends the protocol's operational definitions", () => {
    const s = whatIsSent(d, { request: fillFor("definitions", d, [], undefined, definitions), task: "definitions", answersOf: [], replies: [] }, { definitions });
    expect(s.text).toContain("Operational definitions:\n- Visual impairment: Presenting visual acuity worse than 6/18");
    expect(s.text).toContain("- Age group: 18 to 39, 40 to 59, and 60 years and above.");
  });
});
