import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("Resources in the navigation", () => {
  it("appears between Literature and Pricing once a guide is published", async () => {
    vi.stubEnv("NEXT_PUBLIC_HAS_PUBLISHED_GUIDES", "1");
    const { PRIMARY_NAV } = await import("../site");
    expect(PRIMARY_NAV.map((l) => l.label)).toEqual(["Features", "Research Tools", "Literature", "Resources", "Pricing"]);
  });
  it("is hidden while no guide is published", async () => {
    vi.stubEnv("NEXT_PUBLIC_HAS_PUBLISHED_GUIDES", "0");
    const { PRIMARY_NAV } = await import("../site");
    expect(PRIMARY_NAV.map((l) => l.href)).not.toContain("/resources");
  });
});

describe("the build-time guide check in next.config.ts", () => {
  it("finds the published guides in content/guides", async () => {
    const { default: config } = await import("../../../next.config");
    expect(config.env?.NEXT_PUBLIC_HAS_PUBLISHED_GUIDES).toBe("1");
  });
});
