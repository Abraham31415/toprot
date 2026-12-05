/* eslint-disable @typescript-eslint/no-explicit-any -- the stand-in database records untyped arguments */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The inbound endpoint the Cloudflare Worker calls, and the inbox server actions, with the database and the admin session stood in.
const w = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: any }[],
  rpcError: null as null | { message: string; code?: string },
  session: null as null | { userId: string; role: string; db: any },
  adminRpc: [] as { fn: string; args: any }[],
  sendStatus: "provider_accepted" as string,
  sent: [] as any[],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` }); },
  notFound: () => { throw Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }); },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: async (fn: string, args: any) => { w.rpc.push({ fn, args }); return w.rpcError ? { data: null, error: w.rpcError } : { data: { thread_id: "t9", duplicate: false }, error: null }; } }),
}));
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: any) => { w.sent.push(m); return w.sendStatus === "provider_accepted" ? { status: "provider_accepted", id: "re_1" } : { status: w.sendStatus, error: "boom" }; },
}));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const session = () => {
    if (!w.session) throw Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    return w.session;
  };
  return {
    ...actual,
    requireAdmin: async () => session(),
    requireAdminWrite: async () => { const s = session(); if (s.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s; },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => {
      w.adminRpc.push({ fn, args });
      if (fn === "admin_support_begin_send") return { message_id: "m1", thread_id: "33333333-2222-4333-8444-555555555555", to: args.p_to ?? "ann@x.org", subject: args.p_subject ?? "Re: Hi", in_reply_to: null, references: [], quote: null };
      return null;
    },
  };
});

import { POST } from "@/app/api/support/inbound/route";
import { sendAction, statusAction } from "@/app/admin/inbox/actions";

const SECRET = "s".repeat(40);
const THREAD = "33333333-2222-4333-8444-555555555555";
const MAIL = "From: Ann <ann@x.org>\r\nSubject: Hi\r\nMessage-ID: <m@x>\r\n\r\nHello there\r\n";
const post = (body: string, headers: Record<string, string> = {}) =>
  POST(new Request("https://www.toprot.org/api/support/inbound", { method: "POST", body, headers: { authorization: `Bearer ${SECRET}`, ...headers } }));
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeEach(() => {
  vi.stubEnv("SUPPORT_INBOUND_SECRET", SECRET);
  vi.stubEnv("SUPPORT_FROM_EMAIL", "ToProt Support <support@toprot.org>");
  w.rpc = []; w.rpcError = null; w.adminRpc = []; w.sent = []; w.sendStatus = "provider_accepted";
  w.session = { userId: "admin1", role: "admin", db: {} };
});

describe("inbound endpoint", () => {
  it("refuses a request without the exact secret, and refuses everything while no strong secret is set", async () => {
    expect((await post(MAIL, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await post(MAIL, { authorization: "" })).status).toBe(401);
    vi.stubEnv("SUPPORT_INBOUND_SECRET", "short");
    expect((await post(MAIL, { authorization: "Bearer short" })).status).toBe(401);
    expect(w.rpc).toEqual([]);
  });

  it("stores a parsed copy of the message with the envelope recipient", async () => {
    const res = await post(MAIL, { "x-toprot-envelope-to": "support@toprot.org", "x-toprot-envelope-from": "bounce@x.org" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, thread: "t9", duplicate: false });
    expect(w.rpc[0].fn).toBe("support_ingest");
    expect(w.rpc[0].args.p_msg).toMatchObject({ mailbox: "support@toprot.org", from_email: "ann@x.org", from_name: "Ann", subject: "Hi", body: "Hello there", message_id: "<m@x>", truncated: false });
  });

  it("refuses oversized and empty bodies, and reports limits and failures with distinct statuses", async () => {
    expect((await post(MAIL, { "content-length": "9000000" })).status).toBe(413);
    expect((await post("")).status).toBe(400);
    w.rpcError = { message: "inbound_rate_limited" };
    expect((await post(MAIL)).status).toBe(429);
    w.rpcError = { message: "connection lost" };
    expect((await post(MAIL)).status).toBe(500);
  });
});

describe("inbox actions", () => {
  it("refuse a read-only administrator and a non-administrator before anything is recorded", async () => {
    w.session = { userId: "v", role: "viewer", db: {} };
    expect(await sendAction(undefined, form({ thread: THREAD, body: "Hello" }))).toMatchObject({ ok: false, error: expect.stringMatching(/read-only/) });
    expect(await statusAction(undefined, form({ thread: THREAD, status: "closed" }))).toMatchObject({ ok: false });
    w.session = null;
    await expect(sendAction(undefined, form({ thread: THREAD, body: "Hello" }))).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    expect(w.adminRpc).toEqual([]);
    expect(w.sent).toEqual([]);
  });

  it("check the message and the recipient before recording anything", async () => {
    expect(await sendAction(undefined, form({ thread: THREAD, body: "  " }))).toMatchObject({ ok: false, error: "Write a message first." });
    expect(await sendAction(undefined, form({ to: "a@b.co, c@d.co", subject: "Hi", body: "x" }))).toMatchObject({ ok: false, error: "Enter one valid email address." });
    expect(await sendAction(undefined, form({ to: "a@b.co", subject: "", body: "x" }))).toMatchObject({ ok: false });
    expect(w.adminRpc).toEqual([]);
  });

  it("reply in a conversation and say it was sent only when the provider accepted it", async () => {
    expect(await sendAction(undefined, form({ thread: THREAD, body: "Thanks" }))).toEqual({ ok: true, message: "Sent to ann@x.org. The email provider accepted it." });
    expect(w.adminRpc.map((c) => c.fn)).toEqual(["admin_support_begin_send", "admin_support_finish_send"]);
    expect(w.sent[0]).toMatchObject({ from: "ToProt Support <support@toprot.org>", to: "ann@x.org" });

    w.adminRpc = []; w.sendStatus = "failed";
    expect(await sendAction(undefined, form({ thread: THREAD, body: "Thanks" }))).toMatchObject({ ok: false, error: expect.stringMatching(/^Not sent/) });
    expect(w.adminRpc[1].args).toMatchObject({ p_status: "failed" });
  });

  it("open the new conversation after starting one", async () => {
    await expect(sendAction(undefined, form({ to: "New@Person.org", subject: "Welcome", body: "Hello" }))).rejects.toMatchObject({ digest: expect.stringContaining(`/admin/inbox/${THREAD}`) });
    expect(w.adminRpc[0].args).toMatchObject({ p_thread: null, p_to: "new@person.org", p_subject: "Welcome" });
  });

  it("explain how to set up sending when SUPPORT_FROM_EMAIL is missing", async () => {
    vi.stubEnv("SUPPORT_FROM_EMAIL", "");
    expect(await sendAction(undefined, form({ thread: THREAD, body: "Thanks" }))).toMatchObject({ ok: false, error: expect.stringMatching(/SUPPORT_FROM_EMAIL/) });
    expect(w.adminRpc).toEqual([]);
  });

  it("file a conversation through the audited database function", async () => {
    expect(await statusAction(undefined, form({ thread: THREAD, status: "spam" }))).toEqual({ ok: true, message: "Marked as spam." });
    expect(w.adminRpc[0]).toEqual({ fn: "admin_support_set_status", args: { p_thread: THREAD, p_status: "spam", p_ip: "203.0.113.9" } });
    expect(await statusAction(undefined, form({ thread: THREAD, status: "deleted" }))).toMatchObject({ ok: false });
  });
});
