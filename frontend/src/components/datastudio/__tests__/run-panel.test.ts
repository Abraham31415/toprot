import { describe, expect, it } from "vitest";
import { clampRect } from "../run-panel";

describe("the results panel's place", () => {
  it("stays whole on the screen and never gets smaller than it can be used", () => {
    expect(clampRect({ x: 1200, y: 800, w: 560, h: 600 }, 1280, 900)).toEqual({ x: 712, y: 292, w: 560, h: 600 });
    expect(clampRect({ x: -50, y: -20, w: 100, h: 100 }, 1280, 900)).toEqual({ x: 8, y: 8, w: 360, h: 260 });
    expect(clampRect({ x: 0, y: 0, w: 3000, h: 3000 }, 1280, 900)).toEqual({ x: 8, y: 8, w: 1264, h: 884 });
  });
});
