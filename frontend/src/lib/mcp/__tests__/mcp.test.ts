/* eslint-disable @typescript-eslint/no-explicit-any -- the stand-in database records untyped arguments */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The admin inbox connector: the secret and administrator checks, the MCP messages, and each tool, with the database and Resend stood in.
const w = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: any }[],
  rpcError: null as null | string,
  admins: [{ user_id: "u-admin", role: "owner" }] as { user_id: string; role: string }[],
  emails: { "u-admin": "owner@toprot.org" } as Record<string, string>,
  sent: [] as any[],
  sendStatus: "provider_accepted",
}));

const THREAD = "33333333-2222-4333-8444-555555555555";
const VIEW = {
  thread: { id: THREAD, subject: "Login problem", contact_email: "ann@x.org", contact_name: "Ann", mailbox: "billing@toprot.org", status: "open" },
  user: null,
  messages: [
    { id: "m1", direction: "in", from_email: "ann@x.org", from_name: "Ann", to_email: "billing@toprot.org", subject: "Login problem", body: "I cannot sign in",
      attachments: [], truncated: false, created_at: "2026-12-18T10:00:00Z", delivery_status: null, delivery_error: null, sent_by_email: null },
  ],
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: async () => ({ data: w.admins, error: null }) }),
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: w.emails[id] ? { id, email: w.emails[id] } : null }, error: null }) } },
    rpc: async (fn: string, args: any) => {
      w.rpc.push({ fn, args });
      if (w.rpcError) return { data: null, error: { message: w.rpcError } };
      if (fn === "admin_support_threads") return { data: { total: 1, counts: { open: 1 }, rows: [{ id: THREAD, subject: "Login problem", contact_email: "ann@x.org", last_direction: "in", snippet: "I cannot sign in" }] }, error: null };
      if (fn === "admin_support_thread") return { data: args.p_thread === THREAD ? VIEW : null, error: null };
      if (fn === "admin_support_begin_send") {
        return { data: { message_id: "out1", thread_id: args.p_thread ?? "44444444-2222-4333-8444-555555555555", from: args.p_thread ? "billing@toprot.org" : args.p_from,
          to: args.p_to ?? "ann@x.org", subject: args.p_subject ?? "Re: Login problem", in_reply_to: null, references: [], quote: null }, error: null };
      }
      return { data: null, error: null };
    },
  }),
}));
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (m: any) => { w.sent.push(m); return w.sendStatus === "provider_accepted" ? { status: "provider_accepted", id: "re_1" } : { status: w.sendStatus, error: "boom" }; },
}));

import { POST as postWithKey, GET as getWithKey } from "@/app/api/mcp/[key]/route";
import { POST as postWithHeader } from "@/app/api/mcp/route";
import { resetActorCache, secretMatches } from "@/lib/mcp/auth";
import { handleMcpBody } from "@/lib/mcp/protocol";
import { SERVER_INFO, SUPPORT_TOOLS } from "@/lib/mcp/support-tools";

const SECRET = "k".repeat(48);
const rpcCall = (method: string, params: object = {}, id: number | string = 1) => ({ jsonrpc: "2.0", id, method, params });
const send = (body: unknown, key = SECRET, headers: Record<string, string> = {}) =>
  postWithKey(new Request(`https://www.toprot.org/api/mcp/${key}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }),
    { params: Promise.resolve({ key }) });
const tool = async (name: string, args: object) => (await (await send(rpcCall("tools/call", { name, arguments: args }))).json()).result;

beforeEach(() => {
  vi.stubEnv("MCP_CONNECTOR_SECRET", SECRET);
  vi.stubEnv("MCP_CONNECTOR_ADMIN_EMAIL", "Owner@toprot.org");
  vi.stubEnv("SUPPORT_FROM_EMAIL", "ToProt Support <support@toprot.org>");
  vi.stubEnv("ADMIN_TIMEZONE", "Africa/Kampala");
  w.rpc = []; w.rpcError = null; w.sent = []; w.sendStatus = "provider_accepted";
  w.admins = [{ user_id: "u-admin", role: "owner" }];
  resetActorCache();
});

describe("who may call it", () => {
  it("compares secrets exactly", () => {
    expect(secretMatches(SECRET, SECRET)).toBe(true);
    expect(secretMatches(SECRET + "x", SECRET)).toBe(false);
    expect(secretMatches("", SECRET)).toBe(false);
    expect(secretMatches(SECRET, null)).toBe(false);
  });

  it("answers 404 for a wrong secret and touches nothing", async () => {
    const r = await send(rpcCall("tools/list"), "x".repeat(48));
    expect(r.status).toBe(404);
    expect(w.rpc).toEqual([]);
  });

  it("is off while the secret is unset or short", async () => {
    vi.stubEnv("MCP_CONNECTOR_SECRET", "short");
    expect((await send(rpcCall("tools/list"), "short")).status).toBe(404);
    vi.stubEnv("MCP_CONNECTOR_SECRET", "");
    expect((await send(rpcCall("tools/list"), "")).status).toBe(404);
  });

  it("is off when the named account is not an administrator", async () => {
    vi.stubEnv("MCP_CONNECTOR_ADMIN_EMAIL", "someone@else.org");
    expect((await send(rpcCall("tools/list"))).status).toBe(404);
    resetActorCache();
    vi.stubEnv("MCP_CONNECTOR_ADMIN_EMAIL", "");
    expect((await send(rpcCall("tools/list"))).status).toBe(404);
  });

  it("takes the secret from the Authorization header on /api/mcp", async () => {
    const req = (auth: string) => new Request("https://www.toprot.org/api/mcp", { method: "POST", body: JSON.stringify(rpcCall("ping")), headers: { authorization: auth } });
    expect((await postWithHeader(req(`Bearer ${SECRET}`))).status).toBe(200);
    expect((await postWithHeader(req("Bearer nope"))).status).toBe(404);
  });

  it("refuses GET with 405 for the right secret and 404 otherwise", async () => {
    expect((await getWithKey(new Request("https://x"), { params: Promise.resolve({ key: SECRET }) })).status).toBe(405);
    expect((await getWithKey(new Request("https://x"), { params: Promise.resolve({ key: "nope" }) })).status).toBe(404);
  });
});

describe("the protocol", () => {
  it("initializes with the version the client asked for when supported", async () => {
    const r = await (await send(rpcCall("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "c", version: "1" } }))).json();
    expect(r.result.protocolVersion).toBe("2025-03-26");
    expect(r.result.capabilities.tools).toBeDefined();
    expect(r.result.serverInfo.name).toBe("toprot-admin-inbox");
    const r2 = await (await send(rpcCall("initialize", { protocolVersion: "1999-01-01" }))).json();
    expect(r2.result.protocolVersion).toBe("2025-06-18");
  });

  it("accepts notifications with 202 and no body", async () => {
    const r = await send({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(r.status).toBe(202);
    expect(await r.text()).toBe("");
  });

  it("lists the five tools, with send_email marked as having outside effects", async () => {
    const r = await (await send(rpcCall("tools/list"))).json();
    const names = r.result.tools.map((t: any) => t.name);
    expect(names).toEqual(["list_conversations", "read_conversation", "preview_email", "send_email", "set_conversation_status"]);
    const sendTool = r.result.tools.find((t: any) => t.name === "send_email");
    expect(sendTool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, openWorldHint: true });
  });

  it("answers unknown methods and bad JSON with errors", async () => {
    expect((await (await send(rpcCall("resources/list"))).json()).error.code).toBe(-32601);
    const bad = await postWithKey(new Request("https://x", { method: "POST", body: "{nope" }), { params: Promise.resolve({ key: SECRET }) });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe(-32700);
  });

  it("handles a batch", async () => {
    const out = (await handleMcpBody([rpcCall("ping", {}, 1), { jsonrpc: "2.0", method: "notifications/initialized" }, rpcCall("ping", {}, 2)], SUPPORT_TOOLS, SERVER_INFO, { rpc: async () => null, ip: null })) as any[];
    expect(out.map((r) => r.id)).toEqual([1, 2]);
  });
});

describe("the tools", () => {
  it("lists conversations as the connector's administrator", async () => {
    const r = await tool("list_conversations", { status: "all", limit: 5 });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.conversations[0]).toMatchObject({ conversation_id: THREAD, last_from: "contact" });
    expect(r.structuredContent.sending_addresses).toEqual(["support@toprot.org", "hello@toprot.org", "billing@toprot.org"]);
    expect(w.rpc[0]).toEqual({ fn: "admin_support_threads", args: { p_actor: "u-admin", p_status: "all", p_search: null, p_limit: 5, p_offset: 0 } });
  });

  it("checks arguments before asking the database", async () => {
    expect((await tool("list_conversations", { limit: 500 })).isError).toBe(true);
    expect((await tool("read_conversation", { conversation_id: "not-an-id" })).isError).toBe(true);
    expect(w.rpc).toEqual([]);
  });

  it("reads a conversation", async () => {
    const r = await tool("read_conversation", { conversation_id: THREAD });
    expect(r.structuredContent.messages[0]).toMatchObject({ from: "contact", body: "I cannot sign in" });
    expect((await tool("read_conversation", { conversation_id: "44444444-2222-4333-8444-555555555555" })).isError).toBe(true);
  });

  it("previews a reply from the address the person wrote to, with the quote, and sends nothing", async () => {
    const r = await tool("preview_email", { conversation_id: THREAD, body: "Try resetting your password." });
    expect(r.structuredContent).toMatchObject({ from: "ToProt Billing <billing@toprot.org>", to: "ann@x.org", subject: "Re: Login problem", sent: false });
    expect(r.structuredContent.text).toContain("Try resetting your password.");
    expect(r.structuredContent.text).toContain("Ann <ann@x.org> wrote:\n> I cannot sign in");
    expect(w.sent).toEqual([]);
    expect(w.rpc.map((c) => c.fn)).toEqual(["admin_support_thread"]);
  });

  it("refuses a reply that also names a recipient, and a sender that is not allowed", async () => {
    expect((await tool("preview_email", { conversation_id: THREAD, to: "evil@x.org", body: "Hi" })).isError).toBe(true);
    expect((await tool("send_email", { to: "ann@x.org", subject: "Hi", body: "Hi", from: "ceo@toprot.org" })).isError).toBe(true);
    expect(w.sent).toEqual([]);
  });

  it("sends a reply through the console's path and records the audit source", async () => {
    const r = await tool("send_email", { conversation_id: THREAD, body: "Try resetting your password." });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toMatchObject({ status: "provider_accepted", sent: true, to: "ann@x.org" });
    const begin = w.rpc.find((c) => c.fn === "admin_support_begin_send")!;
    expect(begin.args).toMatchObject({ p_actor: "u-admin", p_thread: THREAD, p_body: "Try resetting your password." });
    expect(begin.args.p_ip).toMatch(/^mcp /);
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].from).toBe("ToProt Billing <billing@toprot.org>");
    expect(w.rpc.find((c) => c.fn === "admin_support_finish_send")!.args).toMatchObject({ p_status: "provider_accepted" });
  });

  it("sends a new email", async () => {
    const r = await tool("send_email", { to: "Bob@Y.org", subject: "Welcome", body: "Hello Bob" });
    expect(r.structuredContent.sent).toBe(true);
    expect(w.sent[0]).toMatchObject({ to: "bob@y.org", subject: "Welcome" });
  });

  it("reports a refused send as an error", async () => {
    w.sendStatus = "failed";
    const r = await tool("send_email", { conversation_id: THREAD, body: "Hi" });
    expect(r.isError).toBe(true);
    expect(r.structuredContent.sent).toBe(false);
  });

  it("passes on what the database refuses, in plain words", async () => {
    w.rpcError = "rate_limited";
    const r = await tool("send_email", { conversation_id: THREAD, body: "Hi" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Too many/);
    expect(w.sent).toEqual([]);
  });

  it("files a conversation", async () => {
    const r = await tool("set_conversation_status", { conversation_id: THREAD, status: "closed" });
    expect(r.isError).toBeUndefined();
    expect(w.rpc[0]).toMatchObject({ fn: "admin_support_set_status", args: { p_thread: THREAD, p_status: "closed" } });
    expect((await tool("set_conversation_status", { conversation_id: THREAD, status: "deleted" })).isError).toBe(true);
  });
});
