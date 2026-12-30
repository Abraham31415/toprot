import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { externalProviders, microsoftSignInEnabled } from "../providers";

// "Sign in with Microsoft" shows only when Supabase says its Azure provider is switched on.
describe("sign-in providers", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co/";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  });
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); });

  const answer = (body: unknown, ok = true) =>
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok, json: async () => body })) as unknown as typeof fetch);

  it("reads Supabase's public settings", async () => {
    answer({ external: { google: true, azure: true, apple: false } });
    expect(await externalProviders()).toEqual({ google: true, azure: true, apple: false });
    expect(await microsoftSignInEnabled()).toBe(true);
    const [url, init] = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toBe("https://abc.supabase.co/auth/v1/settings");
    expect((init.headers as Record<string, string>).apikey).toBe("anon");
  });

  it("hides the button when Azure is off, the answer is odd, or Supabase cannot be reached", async () => {
    answer({ external: { google: true, azure: false } });
    expect(await microsoftSignInEnabled()).toBe(false);
    answer({ external: { azure: "yes" } });
    expect(await microsoftSignInEnabled()).toBe(false);
    answer({}, false);
    expect(await microsoftSignInEnabled()).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await microsoftSignInEnabled()).toBe(false);
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(await microsoftSignInEnabled()).toBe(false);
  });
});
