/* eslint-disable @typescript-eslint/no-explicit-any -- the stand-in database records untyped arguments */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The daily automatic email job and the console actions, with the database and the admin session stood in.
const w = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: any }[],
  adminRpc: [] as { fn: string; args: any }[],
  session: null as null | { userId: string; role: string; email: string; db: any },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const fakeDb = { rpc: async (fn: string, args: any) => { w.rpc.push({ fn, args }); if (fn === "lifecycle_claim") return { data: { sends: [], globals: {} }, error: null }; return { data: 1, error: null }; } };
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeDb }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const session = () => { if (!w.session) throw Object.assign(new Error("404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }); return w.session; };
  return {
    ...actual,
    requireAdmin: async () => session(),
    requireAdminWrite: async () => { const s = session(); if (s.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s; },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.adminRpc.push({ fn, args }); return null; },
  };
});

import { GET as cron } from "@/app/api/email/lifecycle/route";
import { saveTemplateAction, switchAction } from "@/app/admin/automatic-email/actions";

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };

beforeEach(() => {
  w.rpc = []; w.adminRpc = [];
  w.session = { userId: "admin1", role: "admin", email: "me@toprot.org", db: fakeDb };
  vi.stubEnv("CRON_SECRET", "c".repeat(32));
  vi.stubEnv("SUPPORT_FROM_EMAIL", "ToProt Support <support@toprot.org>");
  vi.stubEnv("RESEND_API_KEY", "re_x");
});

describe("daily automatic email job", () => {
  it("refuses a request without the cron secret, and runs with it", async () => {
    expect((await cron(new Request("https://x", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    expect(w.rpc).toEqual([]);
    const ok = await cron(new Request("https://x", { headers: { authorization: `Bearer ${"c".repeat(32)}` } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, claimed: 0 });
    expect(w.rpc.find((c) => c.fn === "lifecycle_claim")?.args).toEqual({ p_limit: 100, p_user: null });
    expect(w.rpc.find((c) => c.fn === "job_run_finish")?.args).toMatchObject({ p_ok: true, p_error: null });
  });

  it("records the run as failed, with what to set, when no sender is set up", async () => {
    vi.stubEnv("SUPPORT_FROM_EMAIL", "");
    vi.stubEnv("BROADCAST_FROM_EMAIL", "");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await cron(new Request("https://x", { headers: { authorization: `Bearer ${"c".repeat(32)}` } }));
    expect(await res.json()).toMatchObject({ ok: false, notConfigured: true });
    expect(w.rpc.find((c) => c.fn === "lifecycle_claim")).toBeUndefined();
    expect(w.rpc.find((c) => c.fn === "job_run_finish")?.args).toMatchObject({ p_ok: false, p_error: expect.stringMatching(/SUPPORT_FROM_EMAIL or BROADCAST_FROM_EMAIL/) });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe("automatic email actions", () => {
  it("saves wording only when every placeholder can be filled", async () => {
    const bad = await saveTemplateAction(undefined, form({ key: "welcome", subject: "Hi {first_name}", body: "You have {credits_left} credits" }));
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/cannot fill \{credits_left\}/) });
    expect(w.adminRpc).toEqual([]);
    const good = await saveTemplateAction(undefined, form({ key: "welcome", subject: "Hi {first_name}", body: "Room for {free_projects} projects.\r\n" }));
    expect(good).toMatchObject({ ok: true });
    expect(w.adminRpc[0]).toMatchObject({ fn: "admin_lifecycle_save", args: { p_key: "welcome", p_body: "Room for {free_projects} projects." } });
  });

  it("switches an email on, and never for a read-only administrator or an unknown email", async () => {
    expect(await switchAction(undefined, form({ key: "teams", enabled: "on" }))).toMatchObject({ ok: true, message: expect.stringMatching(/^Switched on/) });
    expect(w.adminRpc[0]).toMatchObject({ fn: "admin_lifecycle_switch", args: { p_key: "teams", p_enabled: true } });
    expect(await switchAction(undefined, form({ key: "nope", enabled: "on" }))).toMatchObject({ ok: false });
    w.session = { userId: "v", role: "viewer", email: "v@toprot.org", db: fakeDb };
    expect(await switchAction(undefined, form({ key: "teams", enabled: "off" }))).toMatchObject({ ok: false, error: expect.stringMatching(/read-only/) });
    expect(w.adminRpc).toHaveLength(1);
  });
});
