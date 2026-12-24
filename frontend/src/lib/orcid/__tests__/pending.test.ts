import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/collab/next-path";
import { completePath, readPending, signPending } from "../pending";

const ID = "0000-0002-1825-0097";
const KEY = "k".repeat(32);
const NOW = Date.UTC(2026, 11, 24, 12);

describe("ORCID iD held until they log in", () => {
  it("reads back an iD it signed, until it runs out", () => {
    const raw = signPending(ID, NOW, KEY)!;
    expect(readPending(raw, NOW + 60_000, KEY)).toBe(ID);
    expect(readPending(raw, NOW + 31 * 60_000, KEY)).toBeNull();
  });
  it("refuses an edited value, another key, or no key", () => {
    const raw = signPending(ID, NOW, KEY)!;
    expect(readPending(raw.replace(ID, "0000-0001-5109-3700"), NOW, KEY)).toBeNull();
    expect(readPending(raw, NOW, "x".repeat(32))).toBeNull();
    expect(readPending(raw, NOW, "")).toBeNull();
    expect(signPending(ID, NOW, "")).toBeNull();
    expect(readPending("junk", NOW, KEY)).toBeNull();
    expect(readPending(undefined, NOW, KEY)).toBeNull();
  });
  it("never signs an invalid iD", () => {
    expect(signPending("0000-0002-1825-0098", NOW, KEY)).toBeNull();
  });
  it("returns through the linking page to a page sign-in may return to", () => {
    expect(completePath(null)).toBe("/account/orcid/complete");
    expect(completePath("/")).toBe("/account/orcid/complete");
    const p = completePath("/studies/abc");
    expect(safeNext(p)).toBe(p);
  });
});
