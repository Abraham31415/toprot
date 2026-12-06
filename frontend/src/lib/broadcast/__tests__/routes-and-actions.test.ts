/* eslint-disable @typescript-eslint/no-explicit-any -- the stand-in database records untyped arguments */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The unsubscribe endpoint, the daily job and the group email actions, with the database and the admin session stood in.
const w = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: any }[],
  unsubscribed: { email: "ann@x.org", unsubscribed: true } as unknown,
  session: null as null | { userId: string; role: string; email: string; db: any },
  adminRpc: [] as { fn: string; args: any }[],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); },
  notFound: () => { throw Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }); },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const fakeDb = { rpc: async (fn: string, args: any) => { w.rpc.push({ fn, args }); if (fn === "email_unsubscribe") return { data: w.unsubscribed, error: null }; if (fn === "broadcast_claim") return { data: { recipients: [], broadcasts: {}, quota_left: 0 }, error: null }; return { data: 1, error: null }; } };
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeDb }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const session = () => { if (!w.session) throw Object.assign(new Error("404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }); return w.session; };
  return {
    ...actual,
    requireAdmin: async () => session(),
    requireAdminWrite: async () => { const s = session(); if (s.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s; },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.adminRpc.push({ fn, args }); return fn === "admin_broadcast_save" ? { id: "11111111-2222-4333-8444-555555555555" } : { cancelled: 2 }; },
  };
});

import { GET as unsubGet, POST as unsubPost } from "@/app/api/unsubscribe/[token]/route";
import { GET as cron } from "@/app/api/email/broadcasts/route";
import { saveDraftAction, startAction } from "@/app/admin/email/actions";

const TOKEN = "b".repeat(64);
const ID = "11111111-2222-4333-8444-555555555555";
const params = (token: string) => ({ params: Promise.resolve({ token }) });
const form = (o: Record<string, string | string[]>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };

beforeEach(() => {
  w.rpc = []; w.adminRpc = []; w.unsubscribed = { email: "ann@x.org", unsubscribed: true };
  w.session = { userId: "admin1", role: "admin", email: "me@toprot.org", db: fakeDb };
  vi.stubEnv("CRON_SECRET", "c".repeat(32));
  vi.stubEnv("SUPPORT_FROM_EMAIL", "ToProt Support <support@toprot.org>");
  vi.stubEnv("RESEND_API_KEY", "");
});

describe("one-click unsubscribe", () => {
  it("unsubscribes on POST with a valid token, and refuses anything else", async () => {
    expect((await unsubPost(new Request("https://x/api/unsubscribe/t", { method: "POST" }), params(TOKEN))).status).toBe(200);
    expect(w.rpc).toEqual([{ fn: "email_unsubscribe", args: { p_token: TOKEN } }]);
    expect((await unsubPost(new Request("https://x", { method: "POST" }), params("../etc"))).status).toBe(404);
    w.unsubscribed = null;
    expect((await unsubPost(new Request("https://x", { method: "POST" }), params(TOKEN))).status).toBe(404);
  });

  it("only redirects a GET to the page, which asks first", async () => {
    const r = await unsubGet(new Request("https://www.toprot.org/api/unsubscribe/x"), params(TOKEN));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe(`https://www.toprot.org/unsubscribe/${TOKEN}`);
    expect(w.rpc).toEqual([]);
  });
});

describe("daily group email job", () => {
  it("refuses a request without the cron secret, and runs with it", async () => {
    expect((await cron(new Request("https://x", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    expect(w.rpc).toEqual([]);
    const ok = await cron(new Request("https://x", { headers: { authorization: `Bearer ${"c".repeat(32)}` } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, notConfigured: true });
  });
});

describe("group email actions", () => {
  it("saves the chosen people as a draft and opens its review page", async () => {
    await expect(saveDraftAction(undefined, form({ subject: "News", body: "Hi", kind: "news", audience: "users", user: [ID, ID, "junk"] })))
      .rejects.toMatchObject({ digest: expect.stringContaining(`/admin/email/${ID}`) });
    expect(w.adminRpc[0]).toMatchObject({ fn: "admin_broadcast_save", args: { p_id: null, p_kind: "news", p_audience: { type: "users", users: [ID] } } });
    expect(await saveDraftAction(undefined, form({ subject: "News", body: "Hi", kind: "news", audience: "users" }))).toMatchObject({ ok: false, error: expect.stringMatching(/Tick at least one/) });
    expect(await saveDraftAction(undefined, form({ subject: "News", body: "Hi", kind: "ads", audience: "all" }))).toMatchObject({ ok: false });
  });

  it("sends only after the box is ticked, and never for a read-only administrator", async () => {
    expect(await startAction(undefined, form({ id: ID, expected: "2" }))).toMatchObject({ ok: false, error: "Tick the box to confirm sending to 2 people." });
    expect(w.adminRpc).toEqual([]);
    w.session = { userId: "v", role: "viewer", email: "v@toprot.org", db: fakeDb };
    expect(await startAction(undefined, form({ id: ID, expected: "2", confirm: "yes" }))).toMatchObject({ ok: false, error: expect.stringMatching(/read-only/) });
    w.session = { userId: "admin1", role: "admin", email: "me@toprot.org", db: fakeDb };
    const r = await startAction(undefined, form({ id: ID, expected: "2", confirm: "yes" }));
    expect(w.adminRpc[0]).toMatchObject({ fn: "admin_broadcast_start", args: { p_id: ID, p_expected: 2 } });
    expect(r).toMatchObject({ ok: true, message: expect.stringMatching(/^Sending started to 2 people\. Nothing went out yet: sending is not set up/) });
  });
});
