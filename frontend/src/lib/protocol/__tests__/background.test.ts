import { describe, expect, it } from "vitest";
import { BACKGROUND_FIELDS, cleanBackground, frontSections, missingBackground } from "../background";
import { computeCompletion } from "../completion";
import { buildInitialSnapshot, visibleSections } from "../quality";
import type { ProtocolVersionRow } from "../types";

describe("background fields", () => {
  it("keeps only known parts with text, and clean reference lists", () => {
    expect(cleanBackground(null)).toEqual({});
    expect(cleanBackground([])).toEqual({});
    expect(cleanBackground({ known: "Earlier work", problem: "  ", other: "x", gap: 3, refs: { known: ["a", "a", "", 5, "b"], other: ["c"], gap: "d" } }))
      .toEqual({ known: "Earlier work", refs: { known: ["a", "b"] } });
  });

  it("joins the parts into Background, Problem statement and Justification, in order, leaving out empty sections", () => {
    const sections = frontSections({
      known: "Known.", burden_local: "Local.", burden_global: "Global.", problem: "Problem.", refs: { burden_global: ["r1"] },
    });
    expect(sections.map((s) => s.title)).toEqual(["Background", "Problem statement"]);
    expect(sections[0].parts.map((p) => p.text)).toEqual(["Global.", "Local.", "Known."]);
    expect(sections[0].parts[0].refs).toEqual(["r1"]);
    expect(frontSections({})).toEqual([]);
  });

  it("counts four required parts, leaving the burden figures optional", () => {
    expect(BACKGROUND_FIELDS.filter((f) => f.required).map((f) => f.key)).toEqual(["known", "problem", "gap", "justification"]);
    expect(missingBackground({ known: "k", problem: "p" })).toEqual(["the gap", "why this study is needed"]);
  });
});

const version = (over: Partial<ProtocolVersionRow>) =>
  ({ study_title: "T", study_design: "Analytical cross-sectional study", inclusion_criteria: [], exclusion_criteria: [], ...over }) as ProtocolVersionRow;

describe("background section in the protocol", () => {
  it("comes straight after study identity", () => {
    expect(visibleSections("Prospective cohort study").slice(0, 3)).toEqual(["identity", "background", "objectives"]);
  });

  it("is hidden for a case report, whose reason for reporting is its introduction", () => {
    expect(visibleSections("Case report")).not.toContain("background");
  });

  it("is complete once the four required parts are written", () => {
    const empty = computeCompletion(buildInitialSnapshot(version({}), [], []));
    expect(empty.sections.find((s) => s.key === "background")).toMatchObject({ filled: 0, total: 4, complete: false });
    const full = computeCompletion(buildInitialSnapshot(version({ background: { known: "k", problem: "p", gap: "g", justification: "j" } }), [], []));
    expect(full.sections.find((s) => s.key === "background")).toMatchObject({ filled: 4, total: 4, complete: true });
  });

  it("works for a protocol saved before the background column existed", () => {
    const snap = buildInitialSnapshot(version({ background: undefined, scope: undefined }), [], []);
    expect(snap.background).toEqual({});
    expect(snap.scope).toBe("");
  });
});
