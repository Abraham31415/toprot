import { describe, expect, it } from "vitest";
import { keep, kept, placeSearch, readPlace } from "../keep-place";

// The bug: a reload during or after Analyse with AI dropped the person back on the Data Manager, with the plan gone.
describe("the place in Data Studio, kept in the address", () => {
  it("comes back to the Statistical Laboratory with Analyse with AI open after a reload", () => {
    const search = placeSearch("", { section: "analyze", panel: "analyse" });
    expect(search).toBe("?section=analyze&panel=analyse");
    expect(readPlace(search)).toEqual({ section: "analyze", panel: "analyse" });
  });
  it("starts on the data, with no panel, from a plain address or a made-up one", () => {
    expect(readPlace("")).toEqual({ section: "data", panel: null });
    expect(readPlace("?section=admin&panel=analyse")).toEqual({ section: "data", panel: null });
    // A panel opens only in its own section.
    expect(readPlace("?section=results&panel=analyse")).toEqual({ section: "results", panel: null });
    expect(readPlace("?panel=prepare")).toEqual({ section: "data", panel: "prepare" });
    // The AI Research Analyst moved under each result.
    expect(readPlace("?section=ai")).toEqual({ section: "results", panel: null });
  });
  it("keeps other parameters and leaves none behind at the start", () => {
    expect(placeSearch("?ref=email&section=analyze&panel=analyse", { section: "data", panel: null })).toBe("?ref=email");
    expect(placeSearch("?section=analyze", { section: "data", panel: null })).toBe("");
  });
});

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
const isPlan = (x: unknown): x is { rows: string[] } => !!x && Array.isArray((x as { rows?: unknown }).rows);

describe("Analyse with AI's plan, kept for the tab", () => {
  it("brings a plan back for the same version only", () => {
    const s = memory();
    keep(s, "v1", { rows: ["table1"] }, 1000);
    expect(kept(s, "v1", isPlan, 2000)).toEqual({ rows: ["table1"] });
    expect(kept(s, "v2", isPlan, 2000)).toBeNull();
  });
  it("drops a stale, broken or cleared plan", () => {
    const s = memory();
    keep(s, "v1", { rows: ["table1"] }, 0);
    expect(kept(s, "v1", isPlan, 13 * 3600_000)).toBeNull();
    expect(s.m.size).toBe(0);
    s.setItem("toprot:analyse:v1", "{not json");
    expect(kept(s, "v1", isPlan)).toBeNull();
    keep(s, "v1", { rows: ["x"] }); keep(s, "v1", null);
    expect(kept(s, "v1", isPlan)).toBeNull();
    expect(kept(null, "v1", isPlan)).toBeNull();
  });
});
