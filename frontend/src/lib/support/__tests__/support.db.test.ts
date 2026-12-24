/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database functions are untyped JSON */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

// The support inbox functions against a scratch Postgres with every migration applied (see db-harness.ts).
let db: AdminDb;
let owner: string;
let viewer: string;
let plain: string;

const mid = () => `<${randomUUID()}@mail.test>`;
const ingest = (o: Record<string, unknown>) => db.rpc("support_ingest", { p_msg: { mailbox: "support@toprot.org", subject: "Help", body: "Hello", ...o } });
const begin = (actor: string, o: Record<string, unknown>) =>
  db.rpc("admin_support_begin_send", { p_actor: actor, p_thread: null, p_to: null, p_subject: null, p_body: "Hi", p_from: "support@toprot.org", p_ip: null, ...o });

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  plain = await db.user("member@test.local");
}, 120_000);
afterAll(async () => { await db.close(); });

describe("support inbox: receiving", () => {
  it("starts a conversation, links the sender's account, and is safe to repeat", async () => {
    const id = mid();
    const a = await ingest({ from_email: "Member@Test.local", from_name: "Mem Ber", message_id: id, attachments: [{ name: "a.pdf", type: "application/pdf", size: 10 }] });
    expect(a.duplicate).toBe(false);
    const again = await ingest({ from_email: "member@test.local", message_id: id });
    expect(again).toMatchObject({ duplicate: true, thread_id: a.thread_id, message_id: a.message_id });
    const t = (await db.pool.query("select * from public.support_threads where id = $1", [a.thread_id])).rows[0];
    expect(t).toMatchObject({ contact_email: "member@test.local", contact_name: "Mem Ber", user_id: plain, status: "open", unread: true, message_count: 1, mailbox: "support@toprot.org" });
  });

  it("joins a reply by its References header, then by sender and subject, but never across senders", async () => {
    const first = mid();
    const a = await ingest({ from_email: "ref@x.org", subject: "Billing question", message_id: first });
    const byHeader = await ingest({ from_email: "ref@x.org", subject: "something else entirely", message_id: mid(), references: [first] });
    expect(byHeader.thread_id).toBe(a.thread_id);
    const bySubject = await ingest({ from_email: "ref@x.org", subject: "RE: Fwd: billing   QUESTION", message_id: mid() });
    expect(bySubject.thread_id).toBe(a.thread_id);
    const stranger = await ingest({ from_email: "attacker@evil.test", subject: "Billing question", message_id: mid(), in_reply_to: first });
    expect(stranger.thread_id).not.toBe(a.thread_id);
    const blank = await ingest({ from_email: "ref@x.org", subject: "", message_id: mid() });
    expect(blank.thread_id).not.toBe(a.thread_id);
    expect((await db.pool.query("select subject from public.support_threads where id = $1", [blank.thread_id])).rows[0].subject).toBe("(no subject)");
  });

  it("reopens a closed conversation on a new message, but leaves spam in spam", async () => {
    const a = await ingest({ from_email: "reopen@x.org", subject: "Closed one", message_id: mid() });
    await db.rpc("admin_support_set_status", { p_actor: owner, p_thread: a.thread_id, p_status: "closed" });
    await ingest({ from_email: "reopen@x.org", subject: "Re: Closed one", message_id: mid() });
    expect((await db.pool.query("select status from public.support_threads where id = $1", [a.thread_id])).rows[0].status).toBe("open");
    await db.rpc("admin_support_set_status", { p_actor: owner, p_thread: a.thread_id, p_status: "spam" });
    await ingest({ from_email: "reopen@x.org", subject: "Re: Closed one", message_id: mid() });
    expect((await db.pool.query("select status, unread from public.support_threads where id = $1", [a.thread_id])).rows[0]).toEqual({ status: "spam", unread: true });
  });

  it("refuses a message without a sender and stops storing past the hourly limit", async () => {
    await db.rpcFails("support_ingest", { p_msg: { from_email: "nobody" } }, "invalid_sender");
    await db.pool.query("update public.billing_settings set value_num = 0 where key = 'support_inbound_per_hour'");
    await db.rpcFails("support_ingest", { p_msg: { from_email: "flood@x.org", message_id: mid() } }, "inbound_rate_limited");
    await db.pool.query("update public.billing_settings set value_num = 300 where key = 'support_inbound_per_hour'");
  });
});

describe("support inbox: reading and filing", () => {
  it("lists, searches and opens conversations for administrators only", async () => {
    const a = await ingest({ from_email: "list@x.org", subject: "Unique subject zebra", body: "body mentions giraffe", message_id: mid() });
    const list = await db.rpc("admin_support_threads", { p_actor: viewer, p_status: "open", p_search: "giraffe" });
    expect(list.total).toBe(1);
    expect(list.rows[0]).toMatchObject({ id: a.thread_id, subject: "Unique subject zebra", unread: true, snippet: "body mentions giraffe" });
    expect(list.counts.unread).toBeGreaterThan(0);
    const one = await db.rpc("admin_support_thread", { p_actor: viewer, p_thread: a.thread_id });
    expect(one.messages).toHaveLength(1);
    expect((await db.pool.query("select unread from public.support_threads where id = $1", [a.thread_id])).rows[0].unread).toBe(false);
    expect(await db.rpc("admin_support_thread", { p_actor: owner, p_thread: randomUUID() })).toBeNull();
    await db.rpcFails("admin_support_threads", { p_actor: plain }, "not_admin");
    await db.rpcFails("admin_support_thread", { p_actor: plain, p_thread: a.thread_id }, "not_admin");
  });

  it("lets only writing administrators file a conversation, and audits it", async () => {
    const a = await ingest({ from_email: "file@x.org", subject: "File me", message_id: mid() });
    await db.rpcFails("admin_support_set_status", { p_actor: viewer, p_thread: a.thread_id, p_status: "closed" }, "read_only_admin");
    await db.rpcFails("admin_support_set_status", { p_actor: owner, p_thread: a.thread_id, p_status: "deleted" }, "invalid_value");
    await db.rpc("admin_support_set_status", { p_actor: owner, p_thread: a.thread_id, p_status: "closed", p_ip: "203.0.113.1" });
    const audit = (await db.pool.query("select action, details from public.admin_audit_log where target_id = $1", [a.thread_id])).rows;
    expect(audit).toEqual([{ action: "support.status", details: { status: "closed" } }]);
  });
});

describe("support inbox: sending", () => {
  it("replies with threading headers and a quote of the last inbound message, and records the provider's answer", async () => {
    const root = mid(); const second = mid();
    const a = await ingest({ from_email: "reply@x.org", from_name: "Rae", subject: "Question", body: "First", message_id: root });
    await ingest({ from_email: "reply@x.org", subject: "Re: Question", body: "Second", message_id: second, references: [root] });
    const b = await begin(owner, { p_thread: a.thread_id, p_to: "ignored@x.org", p_body: "  Answer  " });
    expect(b).toMatchObject({ thread_id: a.thread_id, to: "reply@x.org", subject: "Re: Question", in_reply_to: second, references: [root, second], quote: { from: "Rae <reply@x.org>", body: "Second" } });
    const row = (await db.pool.query("select * from public.support_messages where id = $1", [b.message_id])).rows[0];
    expect(row).toMatchObject({ direction: "out", body: "Answer", delivery_status: "sending", sent_by: owner, to_email: "reply@x.org" });

    const before = (await db.rpc("collab_email_quota")).day_used;
    await db.rpc("admin_support_finish_send", { p_actor: owner, p_message: b.message_id, p_status: "provider_accepted", p_provider_id: "re_1" });
    await db.rpc("admin_support_finish_send", { p_actor: owner, p_message: b.message_id, p_status: "failed", p_error: "late" });
    expect((await db.pool.query("select delivery_status, provider_id from public.support_messages where id = $1", [b.message_id])).rows[0]).toEqual({ delivery_status: "provider_accepted", provider_id: "re_1" });
    expect(Number((await db.rpc("collab_email_quota")).day_used)).toBe(Number(before) + 1);

    const audit = (await db.pool.query("select details from public.admin_audit_log where action = 'support.email' and target_id = $1", [a.thread_id])).rows;
    expect(audit[0].details).toMatchObject({ to: "reply@x.org", subject: "Re: Question" });
    expect(JSON.stringify(audit)).not.toContain("Answer");
  });

  it("starts a conversation with a user, and the user's reply joins it by subject", async () => {
    const b = await begin(owner, { p_to: " Member@Test.Local ", p_subject: "Your account", p_body: "Hello" });
    expect(b).toMatchObject({ to: "member@test.local", subject: "Your account", in_reply_to: null, quote: null });
    const t = (await db.pool.query("select user_id, contact_email, mailbox from public.support_threads where id = $1", [b.thread_id])).rows[0];
    expect(t).toEqual({ user_id: plain, contact_email: "member@test.local", mailbox: "support@toprot.org" });
    const reply = await ingest({ from_email: "member@test.local", subject: "Re: Your account", message_id: mid() });
    expect(reply.thread_id).toBe(b.thread_id);
    const mine = await db.rpc("admin_support_threads", { p_actor: owner, p_status: "all", p_user: plain });
    expect(mine.rows.map((r: any) => r.id)).toContain(b.thread_id);
  });

  it("refuses read-only and non-administrators, bad input, someone else's send, and sending past the limits", async () => {
    await db.rpcFails("admin_support_begin_send", { p_actor: viewer, p_thread: null, p_to: "a@b.co", p_subject: "s", p_body: "b", p_from: "support@toprot.org" }, "read_only_admin");
    await db.rpcFails("admin_support_begin_send", { p_actor: plain, p_thread: null, p_to: "a@b.co", p_subject: "s", p_body: "b", p_from: "support@toprot.org" }, "not_admin");
    await expect(begin(owner, { p_to: "a@b.co, c@d.co", p_subject: "s" })).rejects.toThrow(/invalid_recipient/);
    await expect(begin(owner, { p_to: "a@b.co", p_subject: "" })).rejects.toThrow(/invalid_subject/);
    await expect(begin(owner, { p_to: "a@b.co", p_subject: "s", p_body: "   " })).rejects.toThrow(/invalid_body/);
    await expect(begin(owner, { p_thread: randomUUID() })).rejects.toThrow(/unknown_thread/);

    const other = await db.admin("admin");
    const b = await begin(owner, { p_to: "a@b.co", p_subject: "s" });
    await db.rpc("admin_support_finish_send", { p_actor: other, p_message: b.message_id, p_status: "provider_accepted" });
    expect((await db.pool.query("select delivery_status from public.support_messages where id = $1", [b.message_id])).rows[0].delivery_status).toBe("sending");

    await db.pool.query("update public.billing_settings set value_num = 0 where key = 'support_sends_per_hour'");
    await expect(begin(other, { p_to: "a@b.co", p_subject: "s" })).rejects.toThrow(/rate_limited/);
    await db.pool.query("update public.billing_settings set value_num = 40 where key = 'support_sends_per_hour'");
    await db.pool.query("update public.billing_settings set value_num = 0 where key = 'collab_resend_daily_limit'");
    await expect(begin(other, { p_to: "a@b.co", p_subject: "s" })).rejects.toThrow(/email_quota_reached/);
    await db.pool.query("update public.billing_settings set value_num = 100 where key = 'collab_resend_daily_limit'");
  });

  it("keeps the tables and functions away from the browser roles", async () => {
    const grants = (await db.pool.query(`select grantee, table_name from information_schema.role_table_grants
      where table_name in ('support_threads', 'support_messages', 'support_files') and grantee in ('anon', 'authenticated')`)).rows;
    expect(grants).toEqual([]);
    const fns = (await db.pool.query(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('anon', p.oid, 'execute') as anon
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'support\\_%' or p.proname like 'admin\\_support\\_%')`)).rows;
    expect(fns.length).toBe(13);
    for (const f of fns) expect(f).toMatchObject({ auth: false, anon: false });
  });
});

describe("support inbox: files for emails", () => {
  const SHA = "a".repeat(64);
  const ids = (...x: string[]) => `{${x.join(",")}}`;

  it("adds a file, checks it against what was declared, and attaches it to a sent email with an audit entry", async () => {
    const f = await db.rpc("admin_support_file_create", { p_actor: owner, p_name: "ToProt-brochure.pdf", p_type: "application/pdf", p_source: "connector", p_size: 1200, p_sha256: SHA });
    expect(f).toMatchObject({ status: "pending", path: `files/${f.id}` });
    await expect(db.rpc("admin_support_file_ready", { p_actor: owner, p_id: f.id, p_size: 1200, p_sha256: "b".repeat(64), p_type: "application/pdf" })).rejects.toThrow(/file_mismatch/);
    await expect(begin(owner, { p_to: "files@x.org", p_subject: "Brochure", p_files: ids(f.id) })).rejects.toThrow(/file_not_ready/);
    const ready = await db.rpc("admin_support_file_ready", { p_actor: owner, p_id: f.id, p_size: 1200, p_sha256: SHA.toUpperCase(), p_type: "application/pdf", p_ip: "mcp 1" });
    expect(ready).toMatchObject({ status: "ready", sha256: SHA, size: 1200 });
    expect((await db.rpc("admin_support_files", { p_actor: viewer })).map((x: any) => x.id)).toContain(f.id);

    const b = await begin(owner, { p_to: "files@x.org", p_subject: "Brochure", p_from: "hello@toprot.org", p_files: ids(f.id, f.id) });
    expect(b.files).toEqual([{ file_id: f.id, name: "ToProt-brochure.pdf", type: "application/pdf", size: 1200, sha256: SHA, path: `files/${f.id}` }]);
    const m = (await db.pool.query("select attachments from public.support_messages where id = $1", [b.message_id])).rows[0];
    expect(m.attachments).toEqual([{ file_id: f.id, name: "ToProt-brochure.pdf", type: "application/pdf", size: 1200 }]);
    const audit = (await db.pool.query("select action, details from public.admin_audit_log where target_id = $1 and action = 'support.email'", [b.thread_id])).rows[0];
    expect(audit.details.attachments[0]).toMatchObject({ name: "ToProt-brochure.pdf", size: 1200 });
    expect((await db.pool.query("select 1 from public.admin_audit_log where action = 'support.file_add' and target_id = $1", [f.id])).rowCount).toBe(1);
  });

  it("keeps read-only administrators out, refuses six files, and drops removed files from sending", async () => {
    await expect(db.rpc("admin_support_file_create", { p_actor: viewer, p_name: "a.pdf", p_type: "application/pdf", p_source: "console" })).rejects.toThrow(/read_only_admin/);
    await expect(db.rpc("admin_support_file_create", { p_actor: owner, p_name: "../a.pdf", p_type: "application/pdf", p_source: "console" })).rejects.toThrow(/invalid_file_name/);
    await expect(begin(owner, { p_to: "x@x.org", p_subject: "S", p_files: ids(...Array.from({ length: 6 }, () => randomUUID())) })).rejects.toThrow(/too_many_files/);
    const f = await db.rpc("admin_support_file_create", { p_actor: owner, p_name: "gone.pdf", p_type: "application/pdf", p_source: "console" });
    await db.rpc("admin_support_file_ready", { p_actor: owner, p_id: f.id, p_size: 10, p_sha256: SHA, p_type: "application/pdf" });
    expect(await db.rpc("admin_support_file_delete", { p_actor: owner, p_id: f.id })).toMatchObject({ status: "deleted" });
    await expect(begin(owner, { p_to: "x@x.org", p_subject: "S", p_files: ids(f.id) })).rejects.toThrow(/file_not_ready/);
    expect(await db.rpc("admin_support_files_get", { p_actor: owner, p_ids: ids(f.id) })).toEqual([]);
  });

  it("still sends without files, as before", async () => {
    const b = await begin(owner, { p_to: "nofiles@x.org", p_subject: "Plain" });
    expect(b.files).toEqual([]);
  });
});
