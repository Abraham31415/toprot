import { describe, expect, it } from "vitest";
import {
  BOX_H, CANVAS, cleanFramework, draftFromVariables, frameworkSvg, frameworkText, labelLines, nextSpot, removeBox, toggleArrow,
  variablesNotPlaced, withVariableNames, type FrameworkVariable,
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
  it("keeps new boxes inside the canvas", () => {
    let f = fw;
    for (let i = 0; i < 20; i++) f = { ...f, boxes: [...f.boxes, { id: `b${i}`, label: "x", group: "independent", ...nextSpot(f, "independent") }] };
    expect(Math.max(...f.boxes.map((b) => b.y))).toBe(CANVAS.height - BOX_H);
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
      { id: "a", label: "Age", group: "independent", variable: "age", x: 0, y: CANVAS.height - BOX_H },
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
