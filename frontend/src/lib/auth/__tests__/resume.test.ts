import { describe, expect, it } from "vitest";
import { saveResume, takeResume } from "../resume";
import { safeNext } from "@/lib/collab/next-path";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

describe("what a page keeps while someone signs in elsewhere", () => {
  it("comes back once, on the same page, for the same purpose", () => {
    const s = memory();
    saveResume("tool-pick", { q: "compare prevalence" }, "/tools", s);
    expect(takeResume("guide-pick", "/tools", s)).toBeNull();
    // A different purpose does not use it up.
    expect(takeResume("tool-pick", "/tools", s)).toEqual({ q: "compare prevalence" });
    expect(takeResume("tool-pick", "/tools", s)).toBeNull();
  });

  it("is not used on another page, and is then forgotten", () => {
    const s = memory();
    saveResume("tool-pick", { q: "x" }, "/tools", s);
    expect(takeResume("tool-pick", "/resources", s)).toBeNull();
    expect(s.m.size).toBe(0);
  });

  it("is forgotten after a day", () => {
    const s = memory();
    saveResume("tool:odds-ratio-calculator", { then: "explain" }, "/tools/odds-ratio-calculator", s);
    const day = 24 * 60 * 60_000;
    expect(takeResume("tool:odds-ratio-calculator", "/tools/odds-ratio-calculator", s, Date.now() + day + 1000)).toBeNull();
  });

  it("ignores what is not its own", () => {
    const s = memory();
    s.setItem("tp_resume", "not json");
    expect(takeResume("tool-pick", "/tools", s)).toBeNull();
  });
});

describe("the pages a sign-in over the page comes back to", () => {
  it("accepts the toolkit, its calculators, the resources and the Literature Explorer with their searches", () => {
    expect(safeNext("/tools?q=compare+prevalence")).toBe("/tools?q=compare+prevalence");
    expect(safeNext("/tools/sample-size-two-proportions")).toBe("/tools/sample-size-two-proportions");
    expect(safeNext("/resources")).toBe("/resources");
    expect(safeNext("/literature?q=myopia&source=pubmed")).toBe("/literature?q=myopia&source=pubmed");
  });
});
