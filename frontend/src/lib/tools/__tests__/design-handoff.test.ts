import { describe, expect, it } from "vitest";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { DESIGNS, type DesignId } from "@/lib/builders/designs";
import { getCalculator } from "@/lib/tools/registry";
import { defaultValues } from "@/lib/tools/draft";
import { designAssistantHref, listedDesignFor, returnWithDesign, safeReturnPath } from "../design-handoff";

const LISTED = new Set(STUDY_DESIGN_OPTIONS.flatMap((g) => g.options));

describe("design hand-off", () => {
  it("maps every assistant design to a design in the picker's list", () => {
    for (const id of Object.keys(DESIGNS) as DesignId[]) {
      for (const aim of ["describe", "risk"] as const) {
        for (const followup of ["short", "long"] as const) expect(LISTED.has(listedDesignFor(id, { aim, followup }))).toBe(true);
      }
    }
  });

  it("only accepts return paths to our own picker pages", () => {
    expect(safeReturnPath("/dashboard")).toBe("/dashboard");
    expect(safeReturnPath("/teams/abc-123/projects")).toBe("/teams/abc-123/projects");
    expect(safeReturnPath("/studies/abc/protocol")).toBe("/studies/abc/protocol");
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/login", "/dashboardx", "javascript:alert(1)", "/studies/a b", "/studies/x".padEnd(300, "x")]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
  });

  it("links out and back with the design in the query", () => {
    expect(designAssistantHref("/studies/abc/protocol")).toBe("/tools/study-design-assistant?return=%2Fstudies%2Fabc%2Fprotocol");
    expect(returnWithDesign("/dashboard", "Case-control study")).toBe("/dashboard?design=Case-control+study");
    expect(returnWithDesign("/dashboard?x=1&design=old", "Systematic review")).toBe("/dashboard?x=1&design=Systematic+review");
  });

  it("the assistant's result offers a listed design to hand back and to apply", () => {
    const tool = getCalculator("study-design-assistant")!;
    const r = tool.run({}, defaultValues(tool.fields));
    expect(r.pickDesign && LISTED.has(r.pickDesign)).toBe(true);
    expect(r.apply?.[0]).toMatchObject({ field: "study_design", text: r.pickDesign });
  });
});
