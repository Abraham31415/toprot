import { describe, expect, it } from "vitest";
import {
  BOX_H, BOX_W, CANVAS, arrowLine, boxHeight, canvasSize, cleanFramework, draftFromVariables, frameworkNarrative, frameworkSvg, frameworkText, labelLines,
  moveItem, nextSpot, placeVariable, removeBox, removeGone, resolveOverlaps, tidyLayout, toggleArrow, updateArrow, variablesGone,
  variablesNotPlaced, withVariableNames, wrapText, type Framework, type FrameworkVariable,
} from "../framework";

const vars: FrameworkVariable[] = [
  { variable_slug: "age", variable_name: "Age", role: "exposure" },
  { variable_slug: "diabetes", variable_name: "Diabetes", role: "exposure" },
  { variable_slug: "sex", variable_name: "Sex", role: "covariate" },
  { variable_slug: "glaucoma", variable_name: "Glaucoma", role: "outcome" },
  { variable_slug: "id", variable_name: "Participant ID", role: "identifier" },
];

const overlapping = (f: Framework) => f.boxes.some((a, i) => f.boxes.some((b, j) => i < j && a.x < b.x + BOX_W && b.x < a.x + BOX_W && a.y < b.y + boxHeight(b) && b.y < a.y + boxHeight(a)));

/** Whether any arrow passes through a box other than the two it joins (the arrow hidden behind a box). */
function arrowThroughBox(f: Framework): boolean {
  return f.arrows.some((a) => {
    const l = arrowLine(f, a)!;
    return f.boxes.some((b) => {
      if (b.id === a.from || b.id === a.to) return false;
      for (let t = 0.02; t < 1; t += 0.02) {
        const x = l.x1 + (l.x2 - l.x1) * t, y = l.y1 + (l.y2 - l.y1) * t;
        if (x > b.x && x < b.x + BOX_W && y > b.y && y < b.y + boxHeight(b)) return true;
      }
      return false;
    });
  });
}

describe("draftFromVariables", () => {
  it("draws one box per group on the left with confounders marked inside, the outcome on the right, one arrow per group", () => {
    const fw = draftFromVariables(vars);
    expect(fw.boxes.map((b) => [b.label, b.group, b.items?.map((i) => [i.label, !!i.confounder]) ?? b.variable])).toEqual([
      ["Sociodemographic factors", "independent", [["Age", false], ["Sex", true]]],
      ["Comorbidities", "independent", [["Diabetes", false]]],
      ["Glaucoma", "dependent", "glaucoma"],
    ]);
    expect(fw.arrows.map((a) => [a.from, a.to])).toEqual([[fw.boxes[0].id, "v_glaucoma"], [fw.boxes[1].id, "v_glaucoma"]]);
    expect(variablesNotPlaced(fw, vars)).toEqual([]);
    expect(overlapping(fw)).toBe(false);
  });

  it("uses the groups given in the Variables list, puts ungrouped leftovers last, and dashes a group of confounders only", () => {
    const fw = draftFromVariables([
      { variable_slug: "fumes", variable_name: "Fumes", role: "exposure", variable_group: "Environmental factors" },
      { variable_slug: "xyz", variable_name: "Something unusual", role: "exposure" },
      { variable_slug: "age", variable_name: "Age", role: "covariate", variable_group: "Host factors" },
      { variable_slug: "biomass", variable_name: "Biomass fuel", role: "exposure", variable_group: " environmental  FACTORS " },
      { variable_slug: "cat", variable_name: "Cataract", role: "outcome", variable_group: "Ocular manifestations" },
    ]);
    expect(fw.boxes.map((b) => [b.label, b.items?.map((i) => i.variable) ?? b.variable])).toEqual([
      ["Environmental factors", ["fumes", "biomass"]],
      ["Host factors", ["age"]],
      ["Other factors", ["xyz"]],
      ["Ocular manifestations", ["cat"]],
    ]);
    expect(fw.arrows.find((a) => a.from === fw.boxes[1].id)).toMatchObject({ dashed: true });
    expect(fw.arrows.find((a) => a.from === fw.boxes[0].id)?.dashed).toBeUndefined();
  });

  it("joins a group to the outcome only where they share an objective; a variable with no objective counts as linked", () => {
    const fw = draftFromVariables([
      { variable_slug: "age", variable_name: "Age", role: "exposure", objective_refs: ["o3"] },
      { variable_slug: "hiv", variable_name: "HIV", role: "exposure", objective_refs: ["o1"] },
      { variable_slug: "smoke", variable_name: "Smoking", role: "exposure" },
      { variable_slug: "cat", variable_name: "Cataract", role: "outcome", objective_refs: ["o3"] },
    ]);
    const from = fw.arrows.map((a) => fw.boxes.find((b) => b.id === a.from)!.label);
    expect(from).toEqual(["Sociodemographic factors", "Lifestyle and environment"]);
  });
});

describe("editing", () => {
  const fw = draftFromVariables(vars);
  it("toggles arrows and removes boxes with their arrows", () => {
    const a = fw.boxes[0].id, b = fw.boxes[1].id;
    const linked = toggleArrow(fw, a, b);
    expect(linked.arrows).toContainEqual({ from: a, to: b });
    expect(toggleArrow(linked, a, b).arrows).toEqual(fw.arrows);
    expect(toggleArrow(fw, a, a)).toBe(fw);
    const gone = removeBox(fw, "v_glaucoma");
    expect(gone.boxes.map((x) => x.id)).not.toContain("v_glaucoma");
    expect(gone.arrows).toEqual([]);
    expect(variablesNotPlaced(gone, vars).map((v) => v.variable_slug)).toEqual(["glaucoma"]);
  });
  it("gives an arrow a note and a dashed line, and takes them off again", () => {
    const [{ from, to }] = fw.arrows;
    const noted = updateArrow(fw, from, to, { note: "  modified by   age ", dashed: true });
    expect(noted.arrows[0]).toEqual({ from, to, note: " modified by age ", dashed: true });
    expect(updateArrow(noted, from, to, { note: " ", dashed: false }).arrows[0]).toEqual({ from, to });
  });
  it("stacks new boxes below the others, growing the canvas instead of piling them up", () => {
    let f = fw;
    for (let i = 0; i < 20; i++) f = { ...f, boxes: [...f.boxes, { id: `b${i}`, label: "x", group: "independent", ...nextSpot(f, "independent") }] };
    const ys = f.boxes.filter((b) => b.group === "independent").map((b) => b.y);
    expect(new Set(ys).size).toBe(ys.length);
    expect(canvasSize(f).height).toBe(Math.max(...ys) + BOX_H + 20);
    expect(canvasSize(fw)).toEqual(CANVAS);
  });
  it("shows each variable's current name and keeps its confounder mark in step with its role", () => {
    const renamed = withVariableNames(fw, [{ ...vars[0], variable_name: "Age in years" }, { ...vars[2], role: "exposure" }]);
    expect(renamed.boxes[0].items!.map((i) => [i.label, !!i.confounder])).toEqual([["Age in years", false], ["Sex", false]]);
    expect(withVariableNames(fw, vars)).toBe(fw);
  });
  it("adds a variable to the box of its group, or a new box joined to the outcome", () => {
    const base = draftFromVariables(vars.filter((v) => v.variable_slug !== "sex"));
    const withSex = placeVariable(base, vars[2]);
    expect(withSex.boxes[0].items!.map((i) => i.variable)).toEqual(["age", "sex"]);
    const withHost = placeVariable(base, { variable_slug: "occ", variable_name: "Occupation", role: "exposure", variable_group: "Host factors" });
    const host = withHost.boxes.find((b) => b.label === "Host factors")!;
    expect(host.group).toBe("independent");
    expect(withHost.arrows).toContainEqual({ from: host.id, to: "v_glaucoma" });
    const twoOutcomes = placeVariable(base, { variable_slug: "cat", variable_name: "Cataract", role: "outcome" });
    expect(twoOutcomes.boxes.find((b) => b.group === "dependent")).toMatchObject({ label: "Outcomes", items: [{ variable: "glaucoma" }, { variable: "cat" }] });
    expect(overlapping(withHost)).toBe(false);
  });
  it("finds and takes out variables that are no longer in the list", () => {
    const left = vars.filter((v) => v.variable_slug !== "sex" && v.variable_slug !== "glaucoma");
    expect(variablesGone(fw, left).map((g) => g.label)).toEqual(["Sex", "Glaucoma"]);
    const f = removeGone(fw, left);
    expect(f.boxes.map((b) => b.label)).toEqual(["Sociodemographic factors", "Comorbidities"]);
    expect(f.boxes[0].items!.map((i) => i.variable)).toEqual(["age"]);
    expect(f.arrows).toEqual([]);
  });
});

describe("cleanFramework", () => {
  it("keeps valid boxes and arrows only, inside the canvas", () => {
    const c = cleanFramework({
      boxes: [
        { id: "a", label: " Age ", group: "independent", x: -5, y: 9999, variable: "age", confounder: true },
        { id: "a", label: "Again", group: "independent", x: 0, y: 0 },
        { id: "b", label: "Glaucoma", group: "dependent", x: 680, y: 56 },
        { id: "c", label: "", group: "dependent", x: 0, y: 0 },
        { id: "d", label: "Bad group", group: "other", x: 0, y: 0 },
        { id: "e", label: "Consequences", group: "consequence", x: 660, y: 200, items: [{ label: "Blindness" }, { label: "" }] },
      ],
      arrows: [{ from: "a", to: "b", note: " modified by sex ", dashed: true }, { from: "a", to: "b" }, { from: "a", to: "zz" }, { from: "b", to: "b" }, { from: "b", to: "e", dashed: "yes" }],
      titles: { independent: "Exposures", dependent: 5 },
    });
    expect(c.boxes).toEqual([
      { id: "a", label: "Age", group: "independent", variable: "age", confounder: true, x: 0, y: 2400 - BOX_H },
      { id: "b", label: "Glaucoma", group: "dependent", x: 680, y: 56 },
      { id: "e", label: "Consequences", group: "consequence", items: [{ label: "Blindness" }], x: 660, y: 200 },
    ]);
    expect(c.arrows).toEqual([{ from: "a", to: "b", note: "modified by sex", dashed: true }, { from: "b", to: "e" }]);
    expect(c.titles).toEqual({ independent: "Exposures", confounder: "Confounding variables", dependent: "Dependent variable", consequence: "Consequences (not measured)" });
    expect(cleanFramework("nonsense").boxes).toEqual([]);
  });
});

describe("output", () => {
  const fw = draftFromVariables(vars);
  it("draws an SVG with every box, arrow and title, escaping text, with dashed lines and notes", () => {
    const f: Framework = {
      ...fw,
      boxes: [...fw.boxes, { id: "z", label: "A <b> & C", group: "consequence", x: 660, y: 300 }],
      arrows: [{ ...fw.arrows[0], note: "modified by <age>", dashed: true }, fw.arrows[1], { from: "v_glaucoma", to: "z" }],
    };
    const svg = frameworkSvg(f);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.match(/<line x1=/g)).toHaveLength(3 + 2); // three arrows and the rules under two group headings
    expect(svg).toContain("Independent variables");
    expect(svg).toContain("Consequences (not measured)");
    expect(svg).toContain("A &lt;b&gt; &amp; C");
    expect(svg).toContain("modified by &lt;age&gt;");
    expect(svg.match(/stroke-dasharray/g)).toHaveLength(2); // the dashed arrow and the consequence box
    expect(svg).toContain("• Sex (confounder)");
  });
  it("describes it in words", () => {
    expect(frameworkText(updateArrow(fw, fw.arrows[0].from, fw.arrows[0].to, { note: "modified by sex" }))).toEqual([
      "Independent variables: Sociodemographic factors (Age, Sex (confounder)); Comorbidities (Diabetes).",
      "Dependent variable: Glaucoma.",
      "Expected relationships: Sociodemographic factors → Glaucoma (modified by sex); Comorbidities → Glaucoma.",
    ]);
    expect(frameworkText(cleanFramework({}))).toEqual([]);
  });
  it("explains the framework in a short paragraph built only from what was drawn", () => {
    const f: Framework = tidyLayout({
      ...fw,
      boxes: [...fw.boxes, { id: "site", label: "Study site", group: "confounder", x: 0, y: 0 }, { id: "cons", label: "Consequences", group: "consequence", x: 0, y: 0, items: [{ label: "Visual impairment" }, { label: "Blindness" }] }],
      arrows: [
        { ...fw.arrows[0], note: "modified by HIV status." }, fw.arrows[1],
        { from: "site", to: "v_glaucoma", dashed: true }, { from: "v_glaucoma", to: "cons", dashed: true }, { from: fw.boxes[1].id, to: fw.boxes[0].id },
      ],
    });
    expect(frameworkNarrative(f)).toBe(
      "Sociodemographic factors (age and sex) and comorbidities (diabetes) are expected to be associated with glaucoma."
      + " Sex and study site are treated as confounders."
      + " On the link from sociodemographic factors to glaucoma: modified by HIV status."
      + " Glaucoma may lead to visual impairment and blindness, which the study does not measure."
      + " The diagram also links comorbidities to sociodemographic factors.",
    );
    const one = draftFromVariables([{ variable_slug: "dm", variable_name: "Diabetes", role: "exposure", variable_group: "HIV status" }, { variable_slug: "g", variable_name: "Glaucoma", role: "outcome" }]);
    expect(frameworkNarrative(one)).toBe("HIV status (diabetes) are expected to be associated with glaucoma.");
    const plain: Framework = { ...one, boxes: [{ id: "a", variable: "dm", label: "Diabetes", group: "independent", x: 20, y: 56 }, one.boxes[1]], arrows: [{ from: "a", to: one.boxes[1].id }] };
    expect(frameworkNarrative(plain)).toBe("Diabetes is expected to be associated with glaucoma.");
    expect(frameworkNarrative(cleanFramework({}))).toBe("");
    expect(frameworkNarrative(f)).not.toContain("→");
  });
  it("wraps long labels instead of cutting them", () => {
    expect(labelLines("Duration of diabetes mellitus in years since diagnosis")).toEqual(["Duration of diabetes", "mellitus in years since", "diagnosis"]);
    expect(wrapText("one two three four five six", 9, 2)).toEqual(["one two", "three…"]);
    const long: Framework = { ...fw, boxes: [{ id: "m", label: "COPD medications", group: "independent", x: 20, y: 56, items: [{ label: "Type of medication (SABA, LAMA, LABA-ICS)" }] }], arrows: [] };
    expect(frameworkSvg(long)).toContain("LABA-ICS)");
    expect(boxHeight(long.boxes[0])).toBeGreaterThan(boxHeight({ ...long.boxes[0], items: [{ label: "Short" }] }));
  });
});

// The COPD study's variables (the user's MMed proposal): four groups of factors, confounders among them, one outcome box.
const copd: FrameworkVariable[] = [
  ["age", "Age", "covariate", "Host factors"], ["sex", "Sex", "exposure", "Host factors"], ["occ", "Occupation", "exposure", "Host factors"],
  ["edu", "Education level", "exposure", "Host factors"], ["smoking", "Smoking history and pack-years", "exposure", "Host factors"],
  ["biomass", "Biomass fuel exposure", "exposure", "Environmental factors"], ["dust", "Occupational dust and fumes", "exposure", "Environmental factors"],
  ["gold", "GOLD ABE group", "exposure", "Clinical factors"], ["duration", "Duration of COPD", "exposure", "Clinical factors"],
  ["exac", "Exacerbations in the past 12 months", "exposure", "Clinical factors"], ["htn", "Hypertension", "exposure", "Clinical factors"],
  ["ics", "Inhaled corticosteroid use, dose and duration", "exposure", "COPD medications"], ["scs", "Systemic corticosteroid use", "exposure", "COPD medications"],
  ["any", "Any ocular manifestation", "outcome", "Ocular manifestations"], ["cat", "Cataract", "outcome", "Ocular manifestations"], ["dry", "Dry eye disease", "outcome", "Ocular manifestations"],
].map(([variable_slug, variable_name, role, variable_group]) => ({ variable_slug, variable_name, role, variable_group }) as FrameworkVariable);

describe("grouped boxes", () => {
  const fw = draftFromVariables(copd);
  it("draws four group boxes and one outcome box, with no arrow hidden behind a box", () => {
    expect(fw.boxes.map((b) => [b.label, b.group, b.items!.length])).toEqual([
      ["Host factors", "independent", 5], ["Environmental factors", "independent", 2], ["Clinical factors", "independent", 4],
      ["COPD medications", "independent", 2], ["Ocular manifestations", "dependent", 3],
    ]);
    expect(fw.arrows).toHaveLength(4);
    expect(overlapping(fw)).toBe(false);
    expect(arrowThroughBox(fw)).toBe(false);
    expect(variablesNotPlaced(fw, copd)).toEqual([]);
  });
  it("lays a confounder box and a consequence box out away from the main arrows", () => {
    const f = tidyLayout({
      ...fw,
      boxes: [...fw.boxes, { id: "site", label: "Study site", group: "confounder", x: 0, y: 0 }, { id: "cons", label: "Visual impairment", group: "consequence", x: 0, y: 0 }],
      arrows: [...fw.arrows, { from: "site", to: "g_outcomes", dashed: true }, { from: "g_outcomes", to: "cons", dashed: true }],
    });
    expect(overlapping(f)).toBe(false);
    expect(arrowThroughBox(f)).toBe(false);
  });
  it("moves a variable to another box, and a box left with one variable becomes a plain box", () => {
    const env = fw.boxes.find((b) => b.label === "Environmental factors")!;
    const clinical = fw.boxes.find((b) => b.label === "Clinical factors")!;
    const f = moveItem(fw, env.id, 0, clinical.id);
    expect(f.boxes.find((b) => b.id === clinical.id)!.items!.map((i) => i.label)).toContain("Biomass fuel exposure");
    const left = f.boxes.find((b) => b.id === env.id)!;
    expect(left.items).toBeUndefined();
    expect(left).toMatchObject({ label: "Occupational dust and fumes", variable: "dust" });
    expect(overlapping(f)).toBe(false);
    // The last variable out takes the box and its arrows with it.
    const g = moveItem(f, env.id, null, clinical.id);
    expect(g.boxes.some((b) => b.id === env.id)).toBe(false);
    expect(g.arrows.some((a) => a.from === env.id)).toBe(false);
    expect(variablesNotPlaced(g, copd)).toEqual([]);
  });
  it("gives a variable a box of its own, keeping its confounder mark", () => {
    const host = fw.boxes.find((b) => b.label === "Host factors")!;
    const f = moveItem(fw, host.id, 0, null);
    expect(f.boxes.find((b) => b.variable === "age")).toMatchObject({ group: "independent", confounder: true });
    expect(overlapping(f)).toBe(false);
  });
  it("pushes overlapping boxes apart, and tidies a column", () => {
    const messy: Framework = { ...fw, boxes: fw.boxes.map((b) => ({ ...b, x: 20, y: 60 })) };
    expect(overlapping(resolveOverlaps(messy))).toBe(false);
    expect(overlapping(tidyLayout(messy))).toBe(false);
  });
  it("keeps grouped boxes when cleaned, names them in words and draws each variable", () => {
    const c = cleanFramework(JSON.parse(JSON.stringify(fw)));
    expect(c).toEqual(fw);
    expect(frameworkText(fw)[0]).toContain("Host factors (Age (confounder), Sex, Occupation, Education level, Smoking history and pack-years)");
    const svg = frameworkSvg(fw);
    expect(svg).toContain("• Biomass fuel exposure");
    expect(svg).toContain(`viewBox="0 0 900 ${canvasSize(fw).height}"`);
  });
});
