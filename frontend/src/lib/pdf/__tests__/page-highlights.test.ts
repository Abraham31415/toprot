import { describe, expect, it } from "vitest";
import { boxesFor, foldText, locateInItems, type PageTextItem } from "../page-highlights";

// Text items as pdf.js gives them for a line broken across items, with a hyphenated word at a line end.
const ITEMS = ["Among 300 infants screened, the preva-", "lence of retinopathy of prematurity", "was 18% (95% CI 14–23).", "Oxygen was not ﬁltered."];

describe("foldText", () => {
  it("drops spaces, hyphens and dashes, lower-cases and expands ligatures", () => {
    expect(foldText("Pre-  term\nInfants – ﬁne")).toBe("preterminfantsfine");
  });
});

describe("locateInItems", () => {
  it("finds a quote that runs across items and a hyphenated line break", () => {
    expect(locateInItems(ITEMS, "the prevalence of retinopathy")).toEqual([
      { item: 0, start: 28, end: 37 },
      { item: 1, start: 0, end: 20 },
    ]);
  });
  it("ignores case, dashes and ligatures", () => {
    expect(locateInItems(ITEMS, "18% (95% CI 14-23)")).toEqual([{ item: 2, start: 4, end: 22 }]);
    expect(locateInItems(ITEMS, "OXYGEN WAS NOT FILTERED")).toEqual([{ item: 3, start: 0, end: 22 }]);
  });
  it("matches fragments joined with ... in order", () => {
    expect(locateInItems(ITEMS, "Among 300 infants ... retinopathy of prematurity")).toEqual([
      { item: 0, start: 0, end: 17 },
      { item: 1, start: 9, end: 35 },
    ]);
    expect(locateInItems(ITEMS, "retinopathy of prematurity ... Among 300 infants")).toBeNull();
  });
  it("refuses text that is not on the page, and fragments too short to place", () => {
    expect(locateInItems(ITEMS, "the incidence of retinopathy")).toBeNull();
    expect(locateInItems(ITEMS, "was 18%")).toBeNull();
    expect(locateInItems(ITEMS, "   ")).toBeNull();
    expect(locateInItems([], "the prevalence of retinopathy")).toBeNull();
  });
});

describe("boxesFor", () => {
  const box = { pageWidth: 600, pageHeight: 800, pageX: 0, pageY: 0 };
  // A 10-point font at x = 60, baseline 100 points from the top of the page (700 from the bottom), 300 points wide for 30 characters.
  const item: PageTextItem = { str: "x".repeat(30), transform: [10, 0, 0, 10, 60, 700], width: 300, fontName: "f1" };

  it("puts a whole item where pdf.js puts its text, in percent of the page", () => {
    const [b] = boxesFor([item], [{ item: 0, start: 0, end: 30 }], box);
    expect(b.left).toBe(10);
    expect(b.width).toBe(50);
    expect(b.top).toBe(11.5); // baseline 100 minus 0.8 of the font height, over 800
    expect(b.height).toBeCloseTo(1.44, 2);
  });
  it("estimates part of an item from its share of the characters, and uses the font's ascent", () => {
    const [b] = boxesFor([item], [{ item: 0, start: 15, end: 30 }], box, () => 1);
    expect(b.left).toBe(35);
    expect(b.width).toBe(25);
    expect(b.top).toBe(11.25);
  });
  it("respects a page box that does not start at zero", () => {
    const [b] = boxesFor([item], [{ item: 0, start: 0, end: 30 }], { ...box, pageX: 60 });
    expect(b.left).toBe(0);
  });
  it("skips rotated and empty items, and a bad page box", () => {
    const rotated: PageTextItem = { ...item, transform: [0, 10, -10, 0, 60, 700] };
    expect(boxesFor([rotated], [{ item: 0, start: 0, end: 5 }], box)).toEqual([]);
    expect(boxesFor([{ ...item, str: "" }], [{ item: 0, start: 0, end: 1 }], box)).toEqual([]);
    expect(boxesFor([item], [{ item: 0, start: 0, end: 5 }], { ...box, pageWidth: 0 })).toEqual([]);
    expect(boxesFor([item], [{ item: 3, start: 0, end: 5 }], box)).toEqual([]);
  });
});

describe("boxesFor with measured widths", () => {
  it("places part of an item by its measured share of the width", () => {
    const item: PageTextItem = { str: "iiiiWWWW", transform: [10, 0, 0, 10, 0, 700], width: 500, fontName: "f1" };
    // A narrow "i" (1) and a wide "W" (4): the four Ws take 16 of the 20 units.
    const measure = (t: string) => [...t].reduce((n, c) => n + (c === "W" ? 4 : 1), 0);
    const [b] = boxesFor([item], [{ item: 0, start: 4, end: 8 }], { pageWidth: 1000, pageHeight: 800, pageX: 0, pageY: 0 }, undefined, measure);
    expect(b.left).toBe(10);
    expect(b.width).toBe(40);
  });
});
