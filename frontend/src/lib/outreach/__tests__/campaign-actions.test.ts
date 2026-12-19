/* eslint-disable @typescript-eslint/no-explicit-any -- arguments recorded from the stand-in calls are read field by field */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The campaign actions and the webhook route, with the administrator check, the database and sending stood in. No email is sent.
const w = vi.hoisted(() => ({ role: "admin", rpc: [] as { fn: string; args: any }[], dispatched: 0, events: [] as any[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const s = () => ({ userId: "admin1", role: w.role, db: {} });
  return {
    ...actual,
    requireAdmin: async () => s(),
    requireAdminWrite: async () => { if (w.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s(); },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.rpc.push({ fn, args }); return {}; },
  };
});
vi.mock("@/lib/outreach/dispatch", () => ({ dispatchOutreach: async () => { w.dispatched++; return { claimed: 2, sent: 2, failed: 0, retry: 0, missing: [] }; } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async (fn: string, args: any) => { w.events.push({ fn, args }); return { data: true, error: null }; } }) }));

import { campaignStateAction, startCampaignAction } from "@/app/admin/leads/campaigns/actions";
import { POST as webhook } from "@/app/api/email/resend-webhook/route";

const ID = "11111111-2222-4333-8444-555555555555";
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const ENV = { RESEND_API_KEY: "re_x", OUTREACH_FROM_EMAIL: "hello@toprot.org", SUPPORT_FROM_EMAIL: "support@toprot.org", OUTREACH_SENDER_NAME: "Jane Doe", OUTREACH_POSTAL_ADDRESS: "PO Box 1, Kampala, Uganda" };

beforeEach(() => {
  w.role = "admin"; w.rpc = []; w.dispatched = 0; w.events = [];
  for (const k of Object.keys(ENV)) delete process.env[k];
  delete process.env.RESEND_WEBHOOK_SECRET;
});

describe("campaign actions", () => {
  it("does not start without the sending settings, the confirmation, or a writing administrator", async () => {
    expect(await startCampaignAction(undefined, form({ id: ID, expected: "3", confirm: "on" }))).toEqual({ ok: false, error: expect.stringContaining("OUTREACH_POSTAL_ADDRESS") });
    Object.assign(process.env, ENV);
    expect(await startCampaignAction(undefined, form({ id: ID, expected: "3" }))).toMatchObject({ ok: false });
    w.role = "viewer";
    expect(await startCampaignAction(undefined, form({ id: ID, expected: "3", confirm: "on" }))).toMatchObject({ ok: false });
    expect(w.rpc).toEqual([]);
    expect(w.dispatched).toBe(0);
  });

  it("starts with the count that was shown, then sends what is due", async () => {
    Object.assign(process.env, ENV);
    const r = await startCampaignAction(undefined, form({ id: ID, expected: "3", confirm: "on" }));
    expect(r).toEqual({ ok: true, message: expect.stringContaining("Started for 3 people. 2 sent now") });
    expect(w.rpc[0]).toMatchObject({ fn: "admin_outreach_campaign_start", args: { p_id: ID, p_expected: 3 } });
    expect(w.dispatched).toBe(1);
  });

  it("pauses, resumes and cancels only by name", async () => {
    expect(await campaignStateAction(undefined, form({ id: ID, action: "delete" }))).toMatchObject({ ok: false });
    expect(await campaignStateAction(undefined, form({ id: ID, action: "pause" }))).toMatchObject({ ok: true });
    expect(w.rpc[0]).toMatchObject({ fn: "admin_outreach_campaign_set", args: { p_action: "pause" } });
  });
});

describe("Resend webhook route", () => {
  const secret = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
  const body = JSON.stringify({ type: "email.complained", data: { email_id: "re_9" } });
  const req = (sig: string) => {
    const ts = String(Math.floor(Date.now() / 1000));
    const good = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`m1.${ts}.${body}`).digest("base64");
    return new Request("https://www.toprot.org/api/email/resend-webhook", { method: "POST", body, headers: { "svix-id": "m1", "svix-timestamp": ts, "svix-signature": sig === "good" ? `v1,${good}` : sig } });
  };

  it("refuses unsigned events and records signed ones", async () => {
    expect((await webhook(req("good"))).status).toBe(401); // no secret configured
    process.env.RESEND_WEBHOOK_SECRET = secret;
    expect((await webhook(req("v1,AAAA"))).status).toBe(401);
    expect(w.events).toEqual([]);
    expect((await webhook(req("good"))).status).toBe(200);
    expect(w.events).toEqual([{ fn: "outreach_provider_event", args: { p_provider_id: "re_9", p_type: "complained", p_permanent: true } }]);
  });
});
