import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The sign-in callback sends people back only to our own known paths, and sends a new account to choose its type first.
const state = { exchangeError: null as null | { message: string }, role: "student" as string | null, createdAt: "2020-01-01T00:00:00Z", kicked: [] as string[] };

vi.mock("@/lib/analytics/attribution", () => ({ recordSignupAttribution: vi.fn(async () => undefined) }));
vi.mock("@/lib/lifecycle/kick", () => ({ sendDueEmailsSoon: (id: string) => { state.kicked.push(id); } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async () => ({ error: state.exchangeError }),
      getUser: async () => ({ data: { user: { id: "u1", created_at: state.createdAt } } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: state.role } }) }) }) }),
  }),
}));

const send = async (query: string, cookie?: string) => {
  const { GET } = await import("@/app/auth/callback/route");
  return GET(new NextRequest(`https://www.toprot.org/auth/callback?${query}`, { headers: cookie ? { cookie } : {} }));
};
const call = async (query: string, cookie?: string) => (await send(query, cookie)).headers.get("location");
const lit = "/literature?keywords=cataract&save=1";

describe("GET /auth/callback", () => {
  beforeEach(() => { state.exchangeError = null; state.role = "student"; state.createdAt = "2020-01-01T00:00:00Z"; state.kicked = []; });

  it("returns to the Literature Explorer after signing in", async () => {
    expect(await call(`code=c&next=${encodeURIComponent(lit)}`)).toBe(`https://www.toprot.org${lit}`);
    expect(await call("code=c&next=/reset-password")).toBe("https://www.toprot.org/reset-password");
  });

  it("never sends anyone to another site or an unknown path", async () => {
    for (const bad of ["@evil.test", "//evil.test", "https://evil.test", "/admin"]) {
      expect(await call(`code=c&next=${encodeURIComponent(bad)}`), bad).toBe("https://www.toprot.org/");
    }
    expect(await call("code=c")).toBe("https://www.toprot.org/");
  });

  it("asks a new account to choose its type first, then carries on", async () => {
    state.role = null;
    expect(await call(`code=c&next=${encodeURIComponent(lit)}`)).toBe(`https://www.toprot.org/onboarding?next=${encodeURIComponent(lit)}`);
  });

  it("reads the return path from the cookie set before Google sign-in or sign-up, and clears it", async () => {
    const res = await send("code=c", `tp_next=${encodeURIComponent(lit)}`);
    expect(res.headers.get("location")).toBe(`https://www.toprot.org${lit}`);
    expect(res.headers.get("set-cookie")).toMatch(/tp_next=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i);
    expect(await call("code=c", `tp_next=${encodeURIComponent("https://evil.test")}`)).toBe("https://www.toprot.org/");
    // The address wins over the cookie (password reset).
    expect(await call("code=c&next=/reset-password", `tp_next=${encodeURIComponent(lit)}`)).toBe("https://www.toprot.org/reset-password");
    // Without a cookie nothing is cleared.
    expect((await send("code=c")).headers.get("set-cookie")).toBeNull();
  });

  it("reports a failed sign-in", async () => {
    state.exchangeError = { message: "bad code" };
    expect(await call(`code=c&next=${encodeURIComponent(lit)}`)).toBe("https://www.toprot.org/login?error=confirmation_failed");
  });

  it("sends the welcome when someone who signed up with email confirms it", async () => {
    state.createdAt = new Date(Date.now() - 60 * 60_000).toISOString();
    // No return path: the plain email sign-up.
    expect(await call("code=c")).toBe("https://www.toprot.org/");
    expect(state.kicked).toEqual(["u1"]);
  });

  it("leaves the welcome to onboarding, old accounts and password resets alone", async () => {
    state.createdAt = new Date(Date.now() - 60 * 60_000).toISOString();
    state.role = null;
    await call(`code=c&next=${encodeURIComponent(lit)}`);
    state.role = "student";
    await call("code=c&next=/reset-password");
    state.createdAt = new Date(Date.now() - 4 * 24 * 60 * 60_000).toISOString();
    await call("code=c");
    expect(state.kicked).toEqual([]);
  });
});
