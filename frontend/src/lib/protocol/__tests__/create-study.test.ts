import { describe, expect, it } from "vitest";
import { newProjectSetup } from "../create-study";
import { PROTOCOL_SWITCH_LABEL, stageSwitches, PATHWAYS } from "../pathways";

describe("new project setup", () => {
  it("starts a project with no design at Research Project, as before", () => {
    expect(newProjectSetup({})).toEqual({ studyDesign: null, stageSettings: {}, stage: "project" });
    expect(newProjectSetup({ studyDesign: "  " })).toEqual({ studyDesign: null, stageSettings: {}, stage: "project" });
  });

  it("starts a project with a design at the next stage of its path", () => {
    expect(newProjectSetup({ studyDesign: "Prospective cohort study" })).toMatchObject({ stage: "protocol", stageSettings: {} });
    expect(newProjectSetup({ studyDesign: "Case report" })).toMatchObject({ stage: "manuscript" });
    expect(newProjectSetup({ studyDesign: "Systematic review", stageSettings: { protocol: false } }))
      .toEqual({ studyDesign: "Systematic review", stageSettings: { protocol: false }, stage: "execution" });
  });

  it("keeps only the switches the design's path has", () => {
    expect(newProjectSetup({ studyDesign: "Secondary data analysis", stageSettings: { recWarning: false } }))
      .toMatchObject({ stageSettings: { recWarning: false }, stage: "protocol" });
    expect(newProjectSetup({ studyDesign: "Case series", stageSettings: { protocol: false, recWarning: false } }))
      .toMatchObject({ stageSettings: { protocol: false, recWarning: false }, stage: "execution" });
    expect(newProjectSetup({ studyDesign: "Analytical cross-sectional study", stageSettings: { protocol: false, recWarning: false } }))
      .toMatchObject({ stageSettings: {}, stage: "protocol" });
    expect(newProjectSetup({ studyDesign: "Systematic review", stageSettings: { protocol: true, recWarning: false } }))
      .toMatchObject({ stageSettings: {} });
  });

  it("refuses a design that is not in the list", () => {
    expect(newProjectSetup({ studyDesign: "My own design" })).toEqual({ error: "Pick a study design from the list, or leave it for later." });
  });

  it("offers the switches each path has, with wording for each", () => {
    expect(stageSwitches(PATHWAYS.full_study)).toEqual({ protocol: false, recWarning: false });
    expect(stageSwitches(PATHWAYS.evidence_synthesis)).toEqual({ protocol: true, recWarning: false });
    expect(stageSwitches(PATHWAYS.secondary_data)).toEqual({ protocol: true, recWarning: true });
    expect(stageSwitches(null)).toEqual({ protocol: false, recWarning: false });
    for (const id of ["evidence_synthesis", "secondary_data"] as const) expect(PROTOCOL_SWITCH_LABEL[id]).toBeTruthy();
  });
});
