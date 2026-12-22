import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openSecret, sealSecret } from "@/lib/crypto/secrets";
import { authorizeUrl, decodeState, encodeState, hasFileScope, providerConfigured } from "../providers";
import { accessToken, removeConnection, saveConnection } from "../tokens";
import { cloudCallback } from "../callback";

const ENV = { GOOGLE_DRIVE_CLIENT_ID: "gid", GOOGLE_DRIVE_CLIENT_SECRET: "gsecret", MICROSOFT_CLIENT_ID: "mid", MICROSOFT_CLIENT_SECRET: "msecret", SECRETS_KEY: Buffer.alloc(32, 3).toString("base64") };
let saved: Record<string, string | undefined>;
beforeEach(() => { saved = {}; for (const [k, v] of Object.entries(ENV)) { saved[k] = process.env[k]; process.env[k] = v; } });
afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const STATE = "a".repeat(48);

// Enough of the Supabase client for one table.
type Rec = Record<string, unknown>;
function fakeDb(rows: Rec[] = []) {
  const from = () => {
    let op: "select" | "update" | "delete" | "upsert" = "select"; let patch: Rec = {};
    const filters: ((r: Rec) => boolean)[] = [];
    const run = () => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (op === "delete") hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      if (op === "upsert") { const i = rows.findIndex((r) => r.user_id === patch.user_id && r.provider === patch.provider); if (i >= 0) rows[i] = { ...patch }; else rows.push({ ...patch }); }
      return { data: op === "select" ? hit.map((r) => ({ ...r })) : null, error: null };
    };
    const q = {
      select: () => q, update: (p: Rec) => { op = "update"; patch = p; return q; }, delete: () => { op = "delete"; return q; },
      upsert: (p: Rec) => { op = "upsert"; patch = p; return q; },
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
      maybeSingle: async () => ({ data: (run().data as Rec[])[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, rows };
}

describe("cloud providers", () => {
  it("are switched on by their own settings", () => {
    expect(providerConfigured("google")).toBe(true);
    delete process.env.MICROSOFT_CLIENT_SECRET;
    expect(providerConfigured("microsoft")).toBe(false);
  });
  it("ask Google only for drive.file, with lasting access, and OneDrive for Files.ReadWrite", () => {
    const g = new URL(authorizeUrl("google", STATE, "https://toprot.test/account/cloud/callback"));
    expect(g.origin).toBe("https://accounts.google.com");
    expect(g.searchParams.get("scope")).toBe("openid email profile https://www.googleapis.com/auth/drive.file");
    expect(g.searchParams.get("access_type")).toBe("offline");
    expect(g.searchParams.get("state")).toBe(STATE);
    const m = new URL(authorizeUrl("microsoft", STATE, "https://toprot.test/account/cloud/callback"));
    expect(m.pathname).toBe("/common/oauth2/v2.0/authorize");
    expect(m.searchParams.get("scope")).toContain("Files.ReadWrite");
    expect(m.searchParams.get("scope")).toContain("offline_access");
  });
  it("check that file access was granted", () => {
    expect(hasFileScope("google", "openid https://www.googleapis.com/auth/drive.file email")).toBe(true);
    expect(hasFileScope("google", "openid email")).toBe(false);
    expect(hasFileScope("microsoft", "https://graph.microsoft.com/Files.ReadWrite User.Read")).toBe(true);
    expect(hasFileScope("microsoft", "User.Read")).toBe(false);
  });
  it("come back only to the Account page or a project page", () => {
    expect(decodeState(encodeState(STATE, "google", "/studies/00000000-0000-0000-0000-000000000001/documents"))?.next).toBe("/studies/00000000-0000-0000-0000-000000000001/documents");
    expect(decodeState(encodeState(STATE, "google", "https://evil.test"))?.next).toBe("/account");
    expect(decodeState(encodeState(STATE, "google", "//evil.test"))?.next).toBe("/account");
    expect(decodeState(encodeState("short", "google", "/account"))).toBeNull();
    expect(decodeState(JSON.stringify({ state: STATE, provider: "dropbox" }))).toBeNull();
  });
});

describe("cloud tokens", () => {
  const tokens = { accessToken: "AT1", refreshToken: "RT1", expiresAt: new Date(Date.now() + 3600_000), scope: "drive.file", idToken: null };
  it("are stored sealed and reused until they are about to end", async () => {
    const { db, rows } = fakeDb();
    await saveConnection(db, "U", "google", tokens, { email: "a@b.test", name: "A" });
    expect(rows[0].refresh_token_sealed).not.toContain("RT1");
    expect(openSecret(String(rows[0].refresh_token_sealed))).toBe("RT1");
    const f = vi.fn();
    expect(await accessToken(db, "U", "google", f as unknown as typeof fetch)).toBe("AT1");
    expect(f).not.toHaveBeenCalled();
  });
  it("are refreshed when ending, keeping a new refresh token when one comes", async () => {
    const { db, rows } = fakeDb([{ user_id: "U", provider: "microsoft", refresh_token_sealed: sealSecret("RT1"), access_token_sealed: sealSecret("OLD"), access_expires_at: new Date(Date.now() + 10_000).toISOString(), status: "ok" }]);
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = new URLSearchParams(String(init?.body));
      expect(body.get("grant_type")).toBe("refresh_token");
      expect(body.get("refresh_token")).toBe("RT1");
      return json({ access_token: "NEW", refresh_token: "RT2", expires_in: 3600 });
    });
    expect(await accessToken(db, "U", "microsoft", f as unknown as typeof fetch)).toBe("NEW");
    expect(openSecret(String(rows[0].refresh_token_sealed))).toBe("RT2");
  });
  it("ask to reconnect when access was withdrawn", async () => {
    const { db, rows } = fakeDb([{ user_id: "U", provider: "google", refresh_token_sealed: sealSecret("RT1"), access_token_sealed: null, access_expires_at: null, status: "ok" }]);
    const f = vi.fn(async () => json({ error: "invalid_grant" }, 400));
    await expect(accessToken(db, "U", "google", f as unknown as typeof fetch)).rejects.toThrow(/Connect again/);
    expect(rows[0].status).toBe("reconnect");
    await expect(accessToken(db, "U", "google", f as unknown as typeof fetch)).rejects.toThrow(/Connect again/);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("tell Google when disconnecting, then forget them", async () => {
    const { db, rows } = fakeDb([{ user_id: "U", provider: "google", refresh_token_sealed: sealSecret("RT1"), status: "ok" }]);
    const f = vi.fn(async (url: string) => { expect(url).toContain("oauth2.googleapis.com/revoke?token=RT1"); return new Response(null); });
    await removeConnection(db, "U", "google", f as unknown as typeof fetch);
    expect(rows).toEqual([]);
    expect(f).toHaveBeenCalledOnce();
  });
});

describe("the connect callback", () => {
  const cookie = encodeState(STATE, "google", "/account");
  const params = (p: Record<string, string>) => new URLSearchParams({ state: STATE, ...p });
  const provider = vi.fn(async (url: string) => url.includes("/token")
    ? json({ access_token: "AT", refresh_token: "RT", expires_in: 3600, scope: "openid https://www.googleapis.com/auth/drive.file" })
    : json({ email: "res@uni.test", name: "Researcher" }));
  it("saves the connection for the signed-in person", async () => {
    const { db, rows } = fakeDb();
    expect(await cloudCallback(params({ code: "C" }), cookie, { userId: "U", db, redirectUri: "r", fetcher: provider as unknown as typeof fetch })).toBe("/account?cloud=connected&provider=google");
    expect(rows[0]).toMatchObject({ user_id: "U", provider: "google", account_email: "res@uni.test", status: "ok" });
  });
  it("refuses a mismatched state, a cancel, or missing file access", async () => {
    const { db, rows } = fakeDb();
    expect(await cloudCallback(params({ code: "C", state: "b".repeat(48) }), cookie, { userId: "U", db, redirectUri: "r", fetcher: provider as unknown as typeof fetch })).toBe("/account?cloud=error");
    expect(await cloudCallback(params({ error: "access_denied" }), cookie, { userId: "U", db, redirectUri: "r" })).toBe("/account?cloud=cancelled&provider=google");
    const noFiles = vi.fn(async () => json({ access_token: "AT", refresh_token: "RT", expires_in: 3600, scope: "openid email" }));
    expect(await cloudCallback(params({ code: "C" }), cookie, { userId: "U", db, redirectUri: "r", fetcher: noFiles as unknown as typeof fetch })).toBe("/account?cloud=noscope&provider=google");
    expect(rows).toEqual([]);
  });
  it("keeps the earlier refresh token when Google sends none", async () => {
    const { db, rows } = fakeDb([{ user_id: "U", provider: "google", refresh_token_sealed: sealSecret("RT-old"), status: "reconnect" }]);
    const noRefresh = vi.fn(async (url: string) => url.includes("/token") ? json({ access_token: "AT", expires_in: 3600, scope: "https://www.googleapis.com/auth/drive.file" }) : json({}));
    expect(await cloudCallback(params({ code: "C" }), cookie, { userId: "U", db, redirectUri: "r", fetcher: noRefresh as unknown as typeof fetch })).toBe("/account?cloud=connected&provider=google");
    expect(openSecret(String(rows[0].refresh_token_sealed))).toBe("RT-old");
    expect(rows[0].status).toBe("ok");
  });
});
