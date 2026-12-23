import { describe, expect, it } from "vitest";
import {
  BOX_H, CANVAS, boxHeight, canvasSize, cleanFramework, draftFromVariables, frameworkSvg, frameworkText, labelLines, moveItem, nextSpot,
  removeBox, resolveOverlaps, tidyLayout, toggleArrow, variablesNotPlaced, withVariableNames, type Framework, type FrameworkVariable,
} from "../framework";

const vars: FrameworkVariable[] = [
  { variable_slug: "age", variable_name: "Age", role: "exposure" },
  { variable_slug: "diabetes", variable_name: "Diabetes", role: "exposure" },
  { variable_slug: "sex", variable_name: "Sex", role: "covariate" },
  { variable_slug: "glaucoma", variable_name: "Glaucoma", role: "outcome" },
  { variable_slug: "id", variable_name: "Participant ID", role: "identifier" },
];

describe("draftFromVariables", () => {
  it("puts exposures, confounders and outcomes in their columns, each pointing to the outcome", () => {
    const fw = draftFromVariables(vars);
    expect(fw.boxes.map((b) => [b.label, b.group])).toEqual([["Age", "independent"], ["Diabetes", "independent"], ["Sex", "confounder"], ["Glaucoma", "dependent"]]);
    expect(fw.boxes[1].y).toBeGreaterThan(fw.boxes[0].y);
    expect(fw.boxes[1].x).toBe(fw.boxes[0].x);
    expect(fw.arrows).toEqual([{ from: "v_age", to: "v_glaucoma" }, { from: "v_diabetes", to: "v_glaucoma" }, { from: "v_sex", to: "v_glaucoma" }]);
    expect(variablesNotPlaced(fw, vars)).toEqual([]);
  });
});

describe("editing", () => {
  const fw = draftFromVariables(vars);
  it("toggles arrows and removes boxes with their arrows", () => {
    const linked = toggleArrow(fw, "v_sex", "v_age");
    expect(linked.arrows).toContainEqual({ from: "v_sex", to: "v_age" });
    expect(toggleArrow(linked, "v_sex", "v_age").arrows).toEqual(fw.arrows);
    expect(toggleArrow(fw, "v_age", "v_age")).toBe(fw);
    const gone = removeBox(fw, "v_glaucoma");
    expect(gone.boxes.map((b) => b.id)).not.toContain("v_glaucoma");
    expect(gone.arrows).toEqual([]);
    expect(variablesNotPlaced(gone, vars).map((v) => v.variable_slug)).toEqual(["glaucoma"]);
  });
  it("stacks new boxes below the others, growing the canvas instead of piling them up", () => {
    let f = fw;
    for (let i = 0; i < 20; i++) f = { ...f, boxes: [...f.boxes, { id: `b${i}`, label: "x", group: "independent", ...nextSpot(f, "independent") }] };
    const ys = f.boxes.filter((b) => b.group === "independent").map((b) => b.y);
    expect(new Set(ys).size).toBe(ys.length);
    expect(canvasSize(f).height).toBe(Math.max(...ys) + BOX_H + 20);
    expect(canvasSize(fw)).toEqual(CANVAS);
  });
  it("shows each variable's current name", () => {
    expect(withVariableNames(fw, [{ ...vars[0], variable_name: "Age in years" }]).boxes[0].label).toBe("Age in years");
  });
});

describe("cleanFramework", () => {
  it("keeps valid boxes and arrows only, inside the canvas", () => {
    const c = cleanFramework({
      boxes: [
        { id: "a", label: " Age ", group: "independent", x: -5, y: 9999, variable: "age" },
        { id: "a", label: "Again", group: "independent", x: 0, y: 0 },
        { id: "b", label: "Glaucoma", group: "dependent", x: 680, y: 56 },
        { id: "c", label: "", group: "dependent", x: 0, y: 0 },
        { id: "d", label: "Bad group", group: "other", x: 0, y: 0 },
      ],
      arrows: [{ from: "a", to: "b" }, { from: "a", to: "b" }, { from: "a", to: "zz" }, { from: "b", to: "b" }],
      titles: { independent: "Exposures", dependent: 5 },
    });
    expect(c.boxes).toEqual([
      { id: "a", label: "Age", group: "independent", variable: "age", x: 0, y: 2400 - BOX_H },
      { id: "b", label: "Glaucoma", group: "dependent", x: 680, y: 56 },
    ]);
    expect(c.arrows).toEqual([{ from: "a", to: "b" }]);
    expect(c.titles).toEqual({ independent: "Exposures", confounder: "Confounding variables", dependent: "Dependent variable" });
    expect(cleanFramework("nonsense").boxes).toEqual([]);
  });
});

describe("output", () => {
  const fw = draftFromVariables(vars);
  it("draws an SVG with every box, arrow and title, escaping text", () => {
    const svg = frameworkSvg({ ...fw, boxes: [...fw.boxes, { id: "z", label: "A <b> & C", group: "confounder", x: 350, y: 300 }] });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.match(/<rect x=/g)).toHaveLength(5);
    expect(svg.match(/<line /g)).toHaveLength(3);
    expect(svg).toContain("Independent variables");
    expect(svg).toContain("A &lt;b&gt; &amp; C");
  });
  it("describes it in words", () => {
    expect(frameworkText(fw)).toEqual([
      "Independent variables: Age; Diabetes.", "Confounding variables: Sex.", "Dependent variable: Glaucoma.",
      "Expected relationships: Age → Glaucoma; Diabetes → Glaucoma; Sex → Glaucoma.",
    ]);
    expect(frameworkText(cleanFramework({}))).toEqual([]);
  });
  it("wraps long labels onto two lines", () => {
    expect(labelLines("Duration of diabetes mellitus in years since diagnosis")).toEqual(["Duration of diabetes", "mellitus in years since d…"]);
  });
});

// The COPD study's variables, which as one box each drew a tangle of arrows.
const copd: FrameworkVariable[] = [
  ["age", "Age", "exposure"], ["sex", "Sex", "exposure"], ["smoking", "Cigarette smoking status", "exposure"], ["biomass", "Biomass fuel exposure", "exposure"],
  ["gold", "COPD severity (GOLD stage)", "covariate"], ["duration", "Duration of COPD", "covariate"], ["ics", "Inhaled corticosteroid use", "covariate"],
  ["scs", "Systemic corticosteroid use", "covariate"], ["htn", "Hypertension", "covariate"], ["dm", "Diabetes mellitus", "covariate"],
  ["any", "Any ocular manifestation", "outcome"], ["dry", "Dry eye disease", "outcome"], ["cat", "Cataract", "outcome"], ["glc", "Glaucoma", "outcome"],
].map(([variable_slug, variable_name, role]) => ({ variable_slug, variable_name, role }) as FrameworkVariable);

const overlapping = (f: Framework) => f.boxes.some((a, i) => f.boxes.some((b, j) => i < j && a.x < b.x + 200 && b.x < a.x + 200 && a.y < b.y + boxHeight(b) && b.y < a.y + boxHeight(a)));

describe("grouped boxes", () => {
  const fw = draftFromVariables(copd);
  it("puts related variables in one box and all outcomes in one box, with one arrow per box", () => {
    expect(fw.boxes.map((b) => [b.label, b.group, b.items?.map((i) => i.label) ?? null])).toEqual([
      ["Sociodemographic factors", "independent", ["Age", "Sex"]],
      ["Lifestyle and environment", "independent", ["Cigarette smoking status", "Biomass fuel exposure"]],
      ["Clinical characteristics", "confounder", ["COPD severity (GOLD stage)", "Duration of COPD", "Inhaled corticosteroid use", "Systemic corticosteroid use"]],
      ["Comorbidities", "confounder", ["Hypertension", "Diabetes mellitus"]],
      ["Outcomes", "dependent", ["Any ocular manifestation", "Dry eye disease", "Cataract", "Glaucoma"]],
    ]);
    expect(fw.arrows).toHaveLength(4);
    expect(overlapping(fw)).toBe(false);
    expect(variablesNotPlaced(fw, copd)).toEqual([]);
  });
  it("moves a variable to another box, and a box left with one variable becomes a plain box", () => {
    const comorb = fw.boxes.find((b) => b.label === "Comorbidities")!;
    const clinical = fw.boxes.find((b) => b.label === "Clinical characteristics")!;
    const f = moveItem(fw, comorb.id, 0, clinical.id);
    expect(f.boxes.find((b) => b.id === clinical.id)!.items!.map((i) => i.label)).toContain("Hypertension");
    const left = f.boxes.find((b) => b.id === comorb.id)!;
    expect(left.items).toBeUndefined();
    expect(left).toMatchObject({ label: "Diabetes mellitus", variable: "dm" });
    expect(overlapping(f)).toBe(false);
    // The last variable out takes the box and its arrows with it.
    const g = moveItem(f, comorb.id, null, clinical.id);
    expect(g.boxes.some((b) => b.id === comorb.id)).toBe(false);
    expect(g.arrows.some((a) => a.from === comorb.id)).toBe(false);
    expect(variablesNotPlaced(g, copd)).toEqual([]);
  });
  it("gives a variable a box of its own, and joins two plain boxes into a group", () => {
    const socio = fw.boxes.find((b) => b.label === "Sociodemographic factors")!;
    const f = moveItem(fw, socio.id, 1, null);
    const sex = f.boxes.find((b) => b.variable === "sex")!;
    expect(sex.group).toBe("independent");
    const joined = moveItem(f, sex.id, null, f.boxes.find((b) => b.variable === "age")!.id);
    const box = joined.boxes.find((b) => b.items?.length === 2 && b.items.some((i) => i.variable === "sex"))!;
    expect(box.label).toBe("Sociodemographic factors");
    expect(overlapping(joined)).toBe(false);
  });
  it("pushes overlapping boxes apart, and tidies a column", () => {
    const messy: Framework = { ...fw, boxes: fw.boxes.map((b) => ({ ...b, x: 20, y: 60 })) };
    expect(overlapping(resolveOverlaps(messy))).toBe(false);
    expect(overlapping(tidyLayout(messy))).toBe(false);
  });
  it("keeps grouped boxes when cleaned, names them in words and draws each variable", () => {
    const c = cleanFramework(JSON.parse(JSON.stringify(fw)));
    expect(c).toEqual(fw);
    expect(frameworkText(fw)[0]).toBe("Independent variables: Sociodemographic factors (Age, Sex); Lifestyle and environment (Cigarette smoking status, Biomass fuel exposure).");
    const svg = frameworkSvg(fw);
    expect(svg).toContain("• Biomass fuel exposure");
    expect(svg).toContain(`viewBox="0 0 900 ${canvasSize(fw).height}"`);
    expect(withVariableNames(fw, [{ ...copd[0], variable_name: "Age in years" }]).boxes[0].items![0].label).toBe("Age in years");
  });
});
