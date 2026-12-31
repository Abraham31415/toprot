import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("Resources in the navigation", () => {
  it("appears before Pricing once a guide is published", async () => {
    vi.stubEnv("NEXT_PUBLIC_HAS_PUBLISHED_GUIDES", "1");
    const { PRIMARY_NAV } = await import("../site");
    expect(PRIMARY_NAV.map((l) => l.label)).toEqual(["Features", "Research Tools", "Literature", "AI Assistant", "Resources", "Pricing"]);
  });
  it("is hidden while no guide is published", async () => {
    vi.stubEnv("NEXT_PUBLIC_HAS_PUBLISHED_GUIDES", "0");
    const { PRIMARY_NAV } = await import("../site");
    expect(PRIMARY_NAV.map((l) => l.href)).not.toContain("/resources");
  });
});

describe("the link marked as the current page", () => {
  it.each([
    ["/features/ai-assistant", ["AI Assistant"]],
    ["/features", ["Features"]],
    ["/features/protocol-builder", ["Features"]],
    ["/tools/sample-size-calculator", ["Research Tools"]],
    ["/citations", ["Literature"]],
    ["/", []],
  ])("on %s is %j", async (path, labels) => {
    const { PRIMARY_NAV, isNavActive } = await import("../site");
    expect(PRIMARY_NAV.filter((l) => isNavActive(l.href, path)).map((l) => l.label)).toEqual(labels);
  });
});

describe("the build-time guide check in next.config.ts", () => {
  it("finds the published guides in content/guides", async () => {
    const { default: config } = await import("../../../next.config");
    expect(config.env?.NEXT_PUBLIC_HAS_PUBLISHED_GUIDES).toBe("1");
  });
});
