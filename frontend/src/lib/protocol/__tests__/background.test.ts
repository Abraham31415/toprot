import { describe, expect, it } from "vitest";
import { BACKGROUND_FIELDS, cleanBackground, foldBurden, frontSections, isAiDraft, missingBackground, textMark } from "../background";
import { placeCitations } from "../background-cites";
import { foldText } from "../folded-fields";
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

describe("one burden box", () => {
  const G = "11111111-1111-4111-8111-111111111111", R = "22222222-2222-4222-8222-222222222222", L = "33333333-3333-4333-8333-333333333333";
  it("joins an earlier protocol's three burden boxes in order, with every reference and citation kept", () => {
    const bg = cleanBackground({
      burden_global: "Glaucoma affects 76 million people. It is the leading cause of irreversible blindness.",
      burden_regional: "Africa has the highest prevalence.",
      burden_local: "Uganda has few studies.",
      known: "Known.",
      refs: { burden_global: [G], burden_regional: [R], burden_local: [L] },
      cites: { burden_global: [{ s: "Glaucoma affects 76 million people.", ids: [G] }] },
    });
    const f = foldBurden(bg);
    expect(f.burden).toBe("Glaucoma affects 76 million people. It is the leading cause of irreversible blindness.\n\nAfrica has the highest prevalence.\n\nUganda has few studies.");
    expect(f.refs?.burden).toEqual([G, R, L]);
    expect(f.known).toBe("Known.");
    expect(Object.keys(f).filter((k) => k.startsWith("burden_"))).toEqual([]);
    expect(Object.keys(f.refs ?? {})).toEqual(["burden"]);
    // Each reference stays in its own paragraph: the anchored one in its sentence, the others at the end of their box's text.
    const placed = placeCitations({ text: f.burden!, refs: f.refs!.burden!, cites: f.cites!.burden! });
    const citedIn = (id: string) => placed.findIndex((p) => p.some((g) => "cite" in g && g.cite.some((c) => c.id === id)));
    expect([citedIn(G), citedIn(R), citedIn(L)]).toEqual([0, 1, 2]);
    expect(placed[0].findIndex((g) => "cite" in g)).toBe(1);
    // The document reads the joined box, and a background already in the new shape comes back unchanged.
    expect(frontSections(cleanBackground(f))[0].parts.map((p) => p.field)).toEqual(["burden", "known"]);
    expect(foldBurden(f)).toEqual(f);
  });

  it("keeps the AI label only for a single drafted box, and reads an unsaved earlier protocol as before", () => {
    const text = "Drafted burden.";
    const f = foldBurden(cleanBackground({ burden_local: text, ai: { burden_local: textMark(text) } }));
    expect(isAiDraft(f, "burden")).toBe(true);
    expect(frontSections({ burden_global: "Global.", burden_local: "Local." })[0].parts.map((p) => p.field)).toEqual(["burden_global", "burden_local"]);
  });
});

describe("folded fields", () => {
  it("adds an earlier draft's data sources or primary analysis to the box that now covers it", () => {
    expect(foldText("Interview.", "Patient charts", "Data sources")).toBe("Interview.\n\nData sources: Patient charts");
    expect(foldText("", "Logistic regression", "Primary analysis")).toBe("Logistic regression");
    expect(foldText("Interview.", null, "Data sources")).toBe("Interview.");
    expect(foldText("Interview.\n\nData sources: Charts", "Charts", "Data sources")).toBe("Interview.\n\nData sources: Charts");
  });
});
