import { afterEach, describe, expect, it, vi } from "vitest";
import { authorizeUrl, decodeState, encodeState, exchangeCode, isValidOrcid, normalizeOrcid, orcidUrl } from "../orcid";
import { cleanLayout } from "@/lib/writing/layout";

describe("ORCID iDs", () => {
  it("checks the ISO 7064 11,2 check digit, including X", () => {
    expect(isValidOrcid("0000-0002-1825-0097")).toBe(true);
    expect(isValidOrcid("0000-0001-5109-3700")).toBe(true);
    expect(isValidOrcid("0000-0002-1694-233X")).toBe(true);
    expect(isValidOrcid("0000-0002-1825-0098")).toBe(false);
    expect(isValidOrcid("0000000218250097")).toBe(false);
    expect(isValidOrcid("0000-0002-1825-009")).toBe(false);
  });
  it("reads an iD pasted as a URL or without dashes", () => {
    expect(normalizeOrcid("https://orcid.org/0000-0002-1825-0097")).toBe("0000-0002-1825-0097");
    expect(normalizeOrcid(" 000000021694233x ")).toBe("0000-0002-1694-233X");
    expect(normalizeOrcid("0000-0002-1825-0098")).toBeNull();
    expect(orcidUrl("0000-0002-1825-0097")).toBe("https://orcid.org/0000-0002-1825-0097");
  });
});

describe("ORCID sign-in connection", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it("asks only for the /authenticate scope and carries the state", () => {
    vi.stubEnv("ORCID_CLIENT_ID", "APP-123");
    const u = new URL(authorizeUrl("s".repeat(32), "https://toprot.example/account/orcid/callback"));
    expect(u.origin).toBe("https://orcid.org");
    expect(u.searchParams.get("scope")).toBe("/authenticate");
    expect(u.searchParams.get("client_id")).toBe("APP-123");
    expect(u.searchParams.get("state")).toBe("s".repeat(32));
    vi.stubEnv("ORCID_SANDBOX", "1");
    expect(new URL(authorizeUrl("x".repeat(32), "https://a/b")).origin).toBe("https://sandbox.orcid.org");
  });
  it("returns the iD ORCID sends back and refuses a malformed one", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ orcid: "0000-0002-1825-0097", name: "Josiah Carberry" }), { status: 200 }));
    expect(await exchangeCode("c", "https://a/b", ok as unknown as typeof fetch)).toEqual({ orcid: "0000-0002-1825-0097", name: "Josiah Carberry" });
    const bad = vi.fn(async () => new Response(JSON.stringify({ orcid: "1234" }), { status: 200 }));
    await expect(exchangeCode("c", "https://a/b", bad as unknown as typeof fetch)).rejects.toThrow(/not valid/);
    const refused = vi.fn(async () => new Response("no", { status: 400 }));
    await expect(exchangeCode("c", "https://a/b", refused as unknown as typeof fetch)).rejects.toThrow(/did not accept/);
  });
  it("keeps the return path on this site and rejects a forged state cookie", () => {
    const s = "a".repeat(40);
    expect(decodeState(encodeState(s, "link"))).toEqual({ state: s, purpose: "link", next: "/account" });
    expect(decodeState(encodeState(s, "signin", "//evil.example"))?.next).toBe("/");
    expect(decodeState(encodeState(s, "link", "//evil.example"))?.next).toBe("/account");
    expect(decodeState(JSON.stringify({ state: "short", purpose: "link" }))).toBeNull();
    expect(decodeState(JSON.stringify({ state: s, purpose: "admin" }))).toBeNull();
    expect(decodeState("not json")).toBeNull();
  });
});

describe("ORCID iD on the title page", () => {
  it("keeps a valid iD and drops anything else", () => {
    expect(cleanLayout({ titlePage: { author: "A", orcid: "0000-0002-1825-0097" } }).titlePage?.orcid).toBe("0000-0002-1825-0097");
    expect(cleanLayout({ titlePage: { author: "A", orcid: "javascript:alert(1)" } }).titlePage?.orcid).toBeUndefined();
  });
});
