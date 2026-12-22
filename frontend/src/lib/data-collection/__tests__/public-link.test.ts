import { describe, expect, it } from "vitest";
import { addressHash, defaultConsent, isPublicToken } from "../public-link";

describe("public link helpers", () => {
  it("accepts only well-formed tokens", () => {
    expect(isPublicToken("a".repeat(64))).toBe(true);
    expect(isPublicToken("A".repeat(64))).toBe(false);
    expect(isPublicToken("../x")).toBe(false);
  });
  it("hashes the address per form and never returns it", () => {
    const a = addressHash("198.51.100.7", "a".repeat(64));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("198");
    expect(addressHash("198.51.100.7", "b".repeat(64))).not.toBe(a);
  });
  it("offers a consent text naming the survey", () => {
    expect(defaultConsent("Clinic survey")).toContain('"Clinic survey"');
  });
});

describe("sign-in return", () => {
  it("brings someone back to a tool page after signing in, as the Questionnaire Builder asks", async () => {
    const { safeNext } = await import("@/lib/collab/next-path");
    expect(safeNext("/tools/questionnaire-builder")).toBe("/tools/questionnaire-builder");
  });
});
