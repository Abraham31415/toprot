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
  files: [] as any[],
  objects: new Map<string, Uint8Array>(),
}));

const sha = async (b: Uint8Array) => (await import("node:crypto")).createHash("sha256").update(b).digest("hex");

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
    storage: {
      from: () => ({
        upload: async (path: string, bytes: Uint8Array) => { w.objects.set(path, new Uint8Array(bytes)); return { data: { path }, error: null }; },
        download: async (path: string) => (w.objects.has(path) ? { data: new Blob([w.objects.get(path)! as BlobPart]), error: null } : { data: null, error: { message: "Object not found" } }),
        createSignedUploadUrl: async (path: string) => ({ data: { signedUrl: `https://db.example/storage/v1/object/upload/sign/support-files/${path}?token=t1`, token: "t1", path }, error: null }),
        remove: async (paths: string[]) => { paths.forEach((p) => w.objects.delete(p)); return { data: [], error: null }; },
      }),
    },
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: w.emails[id] ? { id, email: w.emails[id] } : null }, error: null }) } },
    rpc: async (fn: string, args: any) => {
      w.rpc.push({ fn, args });
      if (w.rpcError) return { data: null, error: { message: w.rpcError } };
      if (fn === "admin_support_threads") return { data: { total: 1, counts: { open: 1 }, rows: [{ id: THREAD, subject: "Login problem", contact_email: "ann@x.org", last_direction: "in", snippet: "I cannot sign in" }] }, error: null };
      if (fn === "admin_support_thread") return { data: args.p_thread === THREAD ? VIEW : null, error: null };
      if (fn === "admin_support_begin_send") {
        const files = (args.p_files ?? []).map((id: string) => w.files.find((f) => f.id === id));
        if (files.some((f: any) => !f || f.status !== "ready")) return { data: null, error: { message: "file_not_ready" } };
        return { data: { message_id: "out1", thread_id: args.p_thread ?? "44444444-2222-4333-8444-555555555555", from: args.p_thread ? "billing@toprot.org" : args.p_from,
          to: args.p_to ?? "ann@x.org", subject: args.p_subject ?? "Re: Login problem", in_reply_to: null, references: [], quote: null,
          files: files.map((f: any) => ({ file_id: f.id, name: f.name, type: f.type, size: f.size, sha256: f.sha256, path: f.path })) }, error: null };
      }
      if (fn === "admin_support_file_create") {
        const id = `aaaaaaaa-0000-4000-8000-${String(w.files.length + 1).padStart(12, "0")}`;
        const f = { id, name: args.p_name, type: args.p_type, size: args.p_size ?? null, sha256: args.p_sha256 ?? null, path: `files/${id}`, source: args.p_source, status: "pending", created_at: "2026-12-24T10:00:00Z", ready_at: null };
        w.files.push(f);
        return { data: { ...f }, error: null };
      }
      if (fn === "admin_support_file_ready") {
        const f = w.files.find((x) => x.id === args.p_id);
        if ((f.size !== null && f.size !== args.p_size) || (f.sha256 !== null && f.sha256 !== args.p_sha256)) return { data: null, error: { message: "file_mismatch" } };
        Object.assign(f, { status: "ready", size: args.p_size, sha256: args.p_sha256, ready_at: "2026-12-24T10:01:00Z" });
        return { data: { ...f }, error: null };
      }
      if (fn === "admin_support_files_get") return { data: w.files.filter((f) => args.p_ids.includes(f.id)).map((f) => ({ ...f })), error: null };
      if (fn === "admin_support_files") return { data: w.files.map((f) => ({ ...f })), error: null };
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
  w.rpc = []; w.rpcError = null; w.sent = []; w.sendStatus = "provider_accepted"; w.files = []; w.objects = new Map();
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

  it("lists the seven tools, with send_email marked as having outside effects", async () => {
    const r = await (await send(rpcCall("tools/list"))).json();
    const names = r.result.tools.map((t: any) => t.name);
    expect(names).toEqual(["list_conversations", "read_conversation", "preview_email", "send_email", "set_conversation_status", "add_attachment", "list_attachments"]);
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

  it("sends a new email, without asking the database about files", async () => {
    const r = await tool("send_email", { to: "Bob@Y.org", subject: "Welcome", body: "Hello Bob" });
    expect(r.structuredContent.sent).toBe(true);
    expect(w.sent[0]).toMatchObject({ to: "bob@y.org", subject: "Welcome" });
    expect(w.sent[0].attachments).toBeUndefined();
    expect("p_files" in w.rpc.find((c) => c.fn === "admin_support_begin_send")!.args).toBe(false);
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

describe("attachments", () => {
  const PDF = new TextEncoder().encode("%PDF-1.7\nbrochure\n%%EOF\n");

  it("adds a small file from base64, checks it and lists it", async () => {
    const r = await tool("add_attachment", { name: "../ToProt-brochure.pdf", content_base64: Buffer.from(PDF).toString("base64") });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toMatchObject({ name: "ToProt-brochure.pdf", type: "application/pdf", size_bytes: PDF.byteLength, status: "ready", ready: true, sha256: await sha(PDF) });
    expect(w.rpc.find((c) => c.fn === "admin_support_file_ready")!.args.p_ip).toMatch(/^mcp /);
    const list = await tool("list_attachments", {});
    expect(list.structuredContent.files[0]).toMatchObject({ name: "ToProt-brochure.pdf", status: "ready" });
  });

  it("refuses kinds of files that cannot be attached and content that is not what the name says", async () => {
    expect((await tool("add_attachment", { name: "setup.exe", content_base64: "TVqQ" })).isError).toBe(true);
    const fake = await tool("add_attachment", { name: "brochure.pdf", content_base64: Buffer.from("MZ not a pdf").toString("base64") });
    expect(fake.isError).toBe(true);
    expect(fake.content[0].text).toMatch(/does not look like a pdf/);
    expect((await tool("add_attachment", { name: "a.pdf", content_base64: "%%%" })).isError).toBe(true);
    expect((await tool("add_attachment", { name: "a.pdf" })).isError).toBe(true);
  });

  it("gives an upload address for a bigger file and checks the upload against the declared size and SHA-256", async () => {
    const big = new Uint8Array(400_000); big.set(PDF);
    const r = await tool("add_attachment", { name: "ToProt-brochure.pdf", size_bytes: big.byteLength, sha256: await sha(big) });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.ready).toBe(false);
    expect(r.structuredContent.upload).toMatchObject({ method: "PUT", headers: { "Content-Type": "application/pdf" } });
    expect(r.content[0].text).toContain("curl -X PUT");
    const id = r.structuredContent.file_id;
    const before = await tool("preview_email", { to: "ann@x.org", subject: "ToProt", body: "Hello", attachments: [id] });
    expect(before.isError).toBe(true);
    expect(before.content[0].text).toMatch(/not been uploaded yet/);
    w.objects.set(`files/${id}`, new Uint8Array([...PDF, 1, 2, 3]));
    const wrong = await tool("preview_email", { to: "ann@x.org", subject: "ToProt", body: "Hello", attachments: [id] });
    expect(wrong.isError).toBe(true);
    expect(wrong.content[0].text).toMatch(/not the file that was declared/);
    w.objects.set(`files/${id}`, big);
    const ok = await tool("preview_email", { to: "ann@x.org", subject: "ToProt", body: "Hello", attachments: [id] });
    expect(ok.isError).toBeUndefined();
    expect(ok.structuredContent.attachments).toEqual([{ file_id: id, name: "ToProt-brochure.pdf", type: "application/pdf", size_bytes: big.byteLength, sha256: await sha(big) }]);
    expect(ok.content[0].text).toContain("Attachments:\n- ToProt-brochure.pdf (application/pdf, 391 KB, SHA-256 ");
    expect(w.sent).toEqual([]);
  });

  it("sends the checked file to Resend and records it with the message", async () => {
    const id = (await tool("add_attachment", { name: "ToProt-brochure.pdf", content_base64: Buffer.from(PDF).toString("base64") })).structuredContent.file_id;
    const r = await tool("send_email", { to: "bob@y.org", subject: "ToProt", body: "Hello", from: "hello@toprot.org", attachments: [id] });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toMatchObject({ sent: true, attachments: [{ name: "ToProt-brochure.pdf", size: PDF.byteLength }] });
    expect(r.content[0].text).toContain("with ToProt-brochure.pdf");
    expect(w.rpc.find((c) => c.fn === "admin_support_begin_send")!.args.p_files).toEqual([id]);
    expect(w.sent[0].from).toBe("ToProt <hello@toprot.org>");
    expect(w.sent[0].attachments).toEqual([{ filename: "ToProt-brochure.pdf", content: Buffer.from(PDF).toString("base64"), contentType: "application/pdf" }]);
  });

  it("does not send when the stored file changed after it was checked", async () => {
    const id = (await tool("add_attachment", { name: "ToProt-brochure.pdf", content_base64: Buffer.from(PDF).toString("base64") })).structuredContent.file_id;
    w.objects.set(`files/${id}`, new TextEncoder().encode("%PDF-1.7 something else"));
    const r = await tool("send_email", { to: "bob@y.org", subject: "ToProt", body: "Hello", attachments: [id] });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/changed in storage/);
    expect(w.sent).toEqual([]);
    expect(w.rpc.find((c) => c.fn === "admin_support_finish_send")!.args).toMatchObject({ p_status: "failed" });
  });

  it("refuses more than five files or ids that are not file ids", async () => {
    const ids = Array.from({ length: 6 }, (_, i) => `aaaaaaaa-0000-4000-8000-00000000000${i}`);
    expect((await tool("preview_email", { to: "ann@x.org", subject: "S", body: "B", attachments: ids })).isError).toBe(true);
    expect((await tool("preview_email", { to: "ann@x.org", subject: "S", body: "B", attachments: ["files/x"] })).isError).toBe(true);
    expect(w.rpc).toEqual([]);
  });
});
