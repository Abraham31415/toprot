import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// The sign-in callback sends people back only to our own known paths, and sends a new account to choose its type first.
const state = { exchangeError: null as null | { message: string }, role: "student" as string | null };

vi.mock("@/lib/analytics/attribution", () => ({ recordSignupAttribution: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async () => ({ error: state.exchangeError }),
      getUser: async () => ({ data: { user: { id: "u1", created_at: "2020-01-01T00:00:00Z" } } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: state.role } }) }) }) }),
  }),
}));

const call = async (query: string) => {
  const { GET } = await import("@/app/auth/callback/route");
  const res = await GET(new Request(`https://www.toprot.org/auth/callback?${query}`) as unknown as NextRequest);
  return res.headers.get("location");
};
const lit = "/literature?keywords=cataract&save=1";

describe("GET /auth/callback", () => {
  beforeEach(() => { state.exchangeError = null; state.role = "student"; });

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

  it("reports a failed sign-in", async () => {
    state.exchangeError = { message: "bad code" };
    expect(await call(`code=c&next=${encodeURIComponent(lit)}`)).toBe("https://www.toprot.org/login?error=confirmation_failed");
  });
});
