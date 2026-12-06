/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database functions are untyped JSON */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

// Group email and replies-from-mailbox against a scratch Postgres with every migration applied (see db-harness.ts).
let db: AdminDb;
let owner: string;
let viewer: string;
let ann: string; let bob: string; let sus: string; let unconf: string; let nonews: string;

const q = async (sql: string, p: unknown[] = []) => (await db.pool.query(sql, p)).rows;
const save = (o: Record<string, unknown> = {}) =>
  db.rpc("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "News", p_body: "Hi {first_name}", p_kind: "news", p_audience: { type: "users", users: [ann, bob, sus, unconf, nonews] }, p_ip: null, ...o });
const setQuota = async (day: number, month = 3000) => {
  await q("update public.billing_settings set value_num = $1 where key = 'collab_resend_daily_limit'", [day]);
  await q("update public.billing_settings set value_num = $1 where key = 'collab_resend_monthly_limit'", [month]);
};

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  ann = await db.user("ann@test.local"); bob = await db.user("Bob@Test.local"); sus = await db.user("sus@test.local");
  unconf = await db.user("unconf@test.local"); nonews = await db.user("nonews@test.local");
  for (const [id, name] of [[ann, "Ann Lee"], [bob, ""], [sus, ""], [unconf, ""], [nonews, ""]]) {
    await q("insert into public.profiles (id, role, full_name) values ($1, 'student', $2) on conflict (id) do update set full_name = excluded.full_name", [id, name]);
  }
  await q("insert into public.account_suspensions (user_id, reason, suspended_by) values ($1, 'Suspended for testing', $2)", [sus, owner]);
  await q("update auth.users set email_confirmed_at = null where id = $1", [unconf]);
  await db.rpc("collab_prefs_set", { p_actor: nonews, p_prefs: { news_email: false } });
}, 120_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await q("update public.broadcasts set status = 'cancelled' where status = 'sending'");
  await q("delete from public.collab_usage");
  await setQuota(100);
});

describe("product news choice", () => {
  it("defaults to on, and can be turned off and on", async () => {
    expect((await db.rpc("collab_prefs_get", { p_actor: ann })).news_email).toBe(true);
    expect((await db.rpc("collab_prefs_get", { p_actor: nonews })).news_email).toBe(false);
    await db.rpcFails("collab_prefs_set", { p_actor: ann, p_prefs: { news_email: "no" } }, "invalid_preference");
  });
});

describe("group email: drafts", () => {
  it("takes a snapshot that leaves out suspended, unconfirmed and (for news) unsubscribed people", async () => {
    const d = await save();
    expect(d).toMatchObject({ queued: 2, skipped: 3, suspended: 1, unconfirmed: 1, unsubscribed: 1 });
    const rows = await q("select email, name, status, skip_reason, length(token) as tl from public.broadcast_recipients where broadcast_id = $1 order by email", [d.id]);
    expect(rows.map((r) => [r.email, r.status, r.skip_reason])).toEqual([
      ["ann@test.local", "queued", null], ["bob@test.local", "queued", null], ["nonews@test.local", "skipped", "unsubscribed"],
      ["sus@test.local", "skipped", "suspended"], ["unconf@test.local", "skipped", "unconfirmed"]]);
    expect(rows[0]).toMatchObject({ name: "Ann Lee", tl: 64 });
    const service = await save({ p_kind: "service" });
    expect(service).toMatchObject({ queued: 3, unsubscribed: 0 });
    const b = await q("select audience_label, created_by from public.broadcasts where id = $1", [d.id]);
    expect(b[0]).toEqual({ audience_label: "5 chosen people", created_by: owner });
  });

  it("covers everyone or a plan, and changes a draft only while it is a draft", async () => {
    const all = await save({ p_audience: { type: "all" } });
    expect(all.queued).toBeGreaterThanOrEqual(4);
    const free = await save({ p_audience: { type: "plan", plan: "free" } });
    expect(free.queued).toBe(all.queued);
    const pro = await save({ p_audience: { type: "plan", plan: "pro" } });
    expect(pro.queued).toBe(0);
    const edited = await db.rpc("admin_broadcast_save", { p_actor: owner, p_id: pro.id, p_subject: "Changed", p_body: "B", p_kind: "service", p_audience: { type: "users", users: [ann] } });
    expect(edited).toMatchObject({ id: pro.id, queued: 1 });
    await db.rpc("admin_broadcast_start", { p_actor: owner, p_id: pro.id, p_expected: 1 });
    await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: pro.id, p_subject: "x", p_body: "x", p_kind: "news", p_audience: { type: "all" } }, "not_a_draft");
    await db.rpcFails("admin_broadcast_delete", { p_actor: owner, p_id: pro.id }, "not_a_draft");
    await db.rpc("admin_broadcast_delete", { p_actor: owner, p_id: all.id });
    expect(await q("select 1 from public.broadcast_recipients where broadcast_id = $1", [all.id])).toEqual([]);
  });

  it("refuses bad input, too many people, read-only and non-administrators", async () => {
    await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "", p_body: "x", p_kind: "news", p_audience: { type: "all" } }, "invalid_subject");
    await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "x", p_body: " ", p_kind: "news", p_audience: { type: "all" } }, "invalid_body");
    await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "x", p_body: "x", p_kind: "spam", p_audience: { type: "all" } }, "invalid_value");
    for (const a of [{ type: "plan", plan: "gold" }, { type: "users", users: [] }, { type: "users", users: ["not-a-uuid"] }, { type: "users", users: [1] }, { type: "everyone" }]) {
      await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "x", p_body: "x", p_kind: "news", p_audience: a }, "invalid_audience");
    }
    await q("update public.billing_settings set value_num = 1 where key = 'broadcast_max_recipients'");
    await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "x", p_body: "x", p_kind: "service", p_audience: { type: "users", users: [ann, bob] } }, "invalid_audience");
    await db.rpcFails("admin_broadcast_save", { p_actor: owner, p_id: null, p_subject: "x", p_body: "x", p_kind: "service", p_audience: { type: "all" } }, "too_many_recipients");
    await q("update public.billing_settings set value_num = 5000 where key = 'broadcast_max_recipients'");
    await db.rpcFails("admin_broadcast_save", { p_actor: viewer, p_id: null, p_subject: "x", p_body: "x", p_kind: "news", p_audience: { type: "all" } }, "read_only_admin");
    await db.rpcFails("admin_broadcast_save", { p_actor: ann, p_id: null, p_subject: "x", p_body: "x", p_kind: "news", p_audience: { type: "all" } }, "not_admin");
    await db.rpcFails("admin_broadcast_people", { p_actor: ann }, "not_admin");
    const people = await db.rpc("admin_broadcast_people", { p_actor: viewer });
    expect(people.find((p: any) => p.id === nonews)).toMatchObject({ email: "nonews@test.local", no_news: true, suspended: false, plan: "free" });
    expect(people.find((p: any) => p.id === sus).suspended).toBe(true);
  });

  it("lists and opens group email for any administrator, never showing unsubscribe links", async () => {
    const d = await save({ p_subject: "Listed" });
    const list = await db.rpc("admin_broadcasts", { p_actor: viewer });
    expect(list.rows.find((r: any) => r.id === d.id)).toMatchObject({ subject: "Listed", status: "draft", counts: { queued: 2 } });
    expect(list.quota).toMatchObject({ day_limit: 100 });
    const one = await db.rpc("admin_broadcast", { p_actor: viewer, p_id: d.id });
    expect(one.recipients).toHaveLength(5);
    expect(JSON.stringify(one)).not.toMatch(/token/);
    expect((await db.rpc("admin_broadcast", { p_actor: viewer, p_id: d.id, p_status: "skipped" })).recipients).toHaveLength(3);
    expect(await db.rpc("admin_broadcast", { p_actor: viewer, p_id: randomUUID() })).toBeNull();
  });
});

describe("group email: test copy and starting", () => {
  it("sends a test copy to the administrator only, audited and counted when accepted", async () => {
    const d = await save();
    const t = await db.rpc("admin_broadcast_test", { p_actor: owner, p_id: d.id, p_ip: "203.0.113.5" });
    expect(t).toMatchObject({ subject: "News", body: "Hi {first_name}", kind: "news" });
    expect(t.to).toMatch(/@test\.local$/);
    await db.rpc("admin_broadcast_test_done", { p_actor: owner, p_id: d.id, p_accepted: true });
    expect((await q("select test_sent_to from public.broadcasts where id = $1", [d.id]))[0].test_sent_to).toBe(t.to);
    expect((await db.rpc("collab_email_quota")).day_used).toBe(1);
    expect((await q("select action, ip from public.admin_audit_log where action = 'broadcast.test' and target_id = $1", [d.id]))[0]).toEqual({ action: "broadcast.test", ip: "203.0.113.5" });
    await db.rpcFails("admin_broadcast_test", { p_actor: viewer, p_id: d.id }, "read_only_admin");
  });

  it("starts only with the confirmed number of people, takes the list again, and audits it", async () => {
    const d = await save();
    await db.rpcFails("admin_broadcast_start", { p_actor: owner, p_id: d.id, p_expected: 5 }, "audience_changed");
    await db.rpc("collab_prefs_set", { p_actor: bob, p_prefs: { news_email: false } });
    await db.rpcFails("admin_broadcast_start", { p_actor: owner, p_id: d.id, p_expected: 2 }, "audience_changed");
    await db.rpc("collab_prefs_set", { p_actor: bob, p_prefs: { news_email: true } });
    const started = await db.rpc("admin_broadcast_start", { p_actor: owner, p_id: d.id, p_expected: 2, p_ip: "203.0.113.6" });
    expect(started.queued).toBe(2);
    const audit = await q("select details from public.admin_audit_log where action = 'broadcast.send' and target_id = $1", [d.id]);
    expect(audit[0].details).toMatchObject({ subject: "News", kind: "news", recipients: 2, skipped: 3 });
    await db.rpcFails("admin_broadcast_start", { p_actor: owner, p_id: d.id, p_expected: 2 }, "not_a_draft");
    const nobody = await save({ p_audience: { type: "users", users: [sus] } });
    await db.rpcFails("admin_broadcast_start", { p_actor: owner, p_id: nobody.id, p_expected: 0 }, "no_recipients");
  });

  it("limits how many sends one administrator starts in a day", async () => {
    await q("update public.billing_settings set value_num = 0 where key = 'broadcast_sends_per_day'");
    const d = await save();
    await db.rpcFails("admin_broadcast_start", { p_actor: owner, p_id: d.id, p_expected: 2 }, "rate_limited");
    await q("update public.billing_settings set value_num = 10 where key = 'broadcast_sends_per_day'");
  });
});

describe("group email: sending", () => {
  const start = async (users: string[], kind = "news") => {
    const d = await save({ p_kind: kind, p_audience: { type: "users", users } });
    await db.rpc("admin_broadcast_start", { p_actor: owner, p_id: d.id, p_expected: d.queued });
    return d.id as string;
  };

  it("hands out only what today's allowance leaves, then records the answers and finishes", async () => {
    const id = await start([ann, bob]);
    await setQuota(1);
    const first = await db.rpc("broadcast_claim", { p_limit: 100 });
    expect(first.recipients).toHaveLength(1);
    expect(first.recipients[0].token).toMatch(/^[0-9a-f]{64}$/);
    expect(first.broadcasts[id]).toMatchObject({ subject: "News", kind: "news" });
    expect((await db.rpc("broadcast_claim", { p_limit: 100 })).recipients).toHaveLength(0); // the claimed one still counts
    expect(await db.rpc("broadcast_finish", { p_results: [{ id: first.recipients[0].id, status: "sent", provider_id: "re_1" }] })).toEqual({ sent: 1, failed: 0, retry: 0 });
    expect((await db.rpc("broadcast_claim", { p_limit: 100 })).recipients).toHaveLength(0); // allowance used up
    await setQuota(100);
    const second = await db.rpc("broadcast_claim", { p_limit: 100 });
    expect(second.recipients).toHaveLength(1);
    await db.rpc("broadcast_finish", { p_results: [{ id: second.recipients[0].id, status: "failed", error: "Resend responded 422" }] });
    const b = await db.rpc("admin_broadcast", { p_actor: owner, p_id: id });
    expect(b.broadcast.status).toBe("sent");
    expect(b.counts).toMatchObject({ sent: 1, failed: 1, queued: 0 });
    expect((await db.rpc("collab_email_quota")).day_used).toBe(1);
  });

  it("puts a busy batch back in the queue, up to three attempts, and recovers abandoned claims", async () => {
    const id = await start([ann]);
    for (let i = 0; i < 3; i++) {
      const c = await db.rpc("broadcast_claim", { p_limit: 10 });
      expect(c.recipients).toHaveLength(1);
      await db.rpc("broadcast_finish", { p_results: [{ id: c.recipients[0].id, status: "retry", error: "Resend responded 429" }] });
    }
    expect((await q("select status, attempts from public.broadcast_recipients where broadcast_id = $1", [id]))[0]).toEqual({ status: "failed", attempts: 3 });

    const id2 = await start([bob]);
    const c = await db.rpc("broadcast_claim", { p_limit: 10 });
    await q("update public.broadcast_recipients set claimed_at = now() - interval '20 minutes' where id = $1", [c.recipients[0].id]);
    expect((await db.rpc("broadcast_claim", { p_limit: 10 })).recipients.map((r: any) => r.id)).toEqual([c.recipients[0].id]);
    await db.rpc("broadcast_finish", { p_results: [{ id: c.recipients[0].id, status: "sent" }, { id: c.recipients[0].id, status: "sent" }] });
    expect((await db.rpc("broadcast_counts", { p_id: id2 })).sent).toBe(1);
    await db.rpcFails("broadcast_finish", { p_results: [{ id: c.recipients[0].id, status: "delivered" }] }, "invalid_value");
  });

  it("skips people who unsubscribed or were suspended after the send started, but not from a service notice", async () => {
    const news = await start([ann, bob]);
    await db.rpc("collab_prefs_set", { p_actor: bob, p_prefs: { news_email: false } });
    const c = await db.rpc("broadcast_claim", { p_limit: 10 });
    expect(c.recipients.map((r: any) => r.email)).toEqual(["ann@test.local"]);
    expect((await db.rpc("broadcast_counts", { p_id: news })).unsubscribed).toBe(1);
    await db.rpc("broadcast_finish", { p_results: [{ id: c.recipients[0].id, status: "sent" }] });

    const service = await start([ann, bob], "service");
    const s = await db.rpc("broadcast_claim", { p_limit: 10 });
    expect(s.recipients.map((r: any) => r.email).sort()).toEqual(["ann@test.local", "bob@test.local"]);
    await db.rpc("broadcast_finish", { p_results: s.recipients.map((r: any) => ({ id: r.id, status: "sent" })) });
    expect((await db.rpc("broadcast_counts", { p_id: service })).sent).toBe(2);
    await db.rpc("collab_prefs_set", { p_actor: bob, p_prefs: { news_email: true } });
  });

  it("stops a send: nobody waiting gets it, and it is audited", async () => {
    const id = await start([ann, bob]);
    const c = await db.rpc("admin_broadcast_cancel", { p_actor: owner, p_id: id, p_ip: null });
    expect(c).toMatchObject({ cancelled: 2, queued: 0 });
    expect((await db.rpc("broadcast_claim", { p_limit: 10 })).recipients).toHaveLength(0);
    expect(await q("select 1 from public.admin_audit_log where action = 'broadcast.cancel' and target_id = $1", [id])).toHaveLength(1);
    await db.rpcFails("admin_broadcast_cancel", { p_actor: owner, p_id: id }, "not_sending");
    await db.rpcFails("admin_broadcast_cancel", { p_actor: viewer, p_id: id }, "read_only_admin");
  });
});

describe("unsubscribe link", () => {
  it("turns off product news for that person only, and is safe to repeat", async () => {
    const d = await save({ p_audience: { type: "users", users: [ann] } });
    const token = (await q("select token from public.broadcast_recipients where broadcast_id = $1", [d.id]))[0].token;
    expect(await db.rpc("email_unsubscribe_info", { p_token: token })).toEqual({ email: "ann@test.local", unsubscribed: false });
    expect(await db.rpc("email_unsubscribe", { p_token: token })).toEqual({ email: "ann@test.local", unsubscribed: true });
    expect(await db.rpc("email_unsubscribe", { p_token: token })).toEqual({ email: "ann@test.local", unsubscribed: true });
    expect((await db.rpc("collab_prefs_get", { p_actor: ann })).news_email).toBe(false);
    expect((await db.rpc("collab_prefs_get", { p_actor: bob })).news_email).toBe(true);
    expect((await db.rpc("broadcast_counts", { p_id: d.id })).unsubscribed_after).toBe(1);
    expect(await db.rpc("email_unsubscribe", { p_token: "f".repeat(64) })).toBeNull();
    expect(await db.rpc("email_unsubscribe", { p_token: "' or 1=1 --" })).toBeNull();
    expect(await db.rpc("email_unsubscribe_info", { p_token: "nope" })).toBeNull();
    await db.rpc("collab_prefs_set", { p_actor: ann, p_prefs: { news_email: true } });
  });
});

describe("support replies from the address the person wrote to", () => {
  // A text[] argument (PostgREST turns the JSON array the server sends into one; the harness needs the literal).
  const options = "{support@toprot.org,hello@toprot.org,billing@toprot.org}";
  it("answers from the conversation's own address when allowed, otherwise from the address asked for", async () => {
    const billing = await db.rpc("support_ingest", { p_msg: { mailbox: "billing@toprot.org", from_email: "payer@x.org", subject: "Invoice", body: "?", message_id: `<${randomUUID()}@x>` } });
    const r = await db.rpc("admin_support_begin_send", { p_actor: owner, p_thread: billing.thread_id, p_to: null, p_subject: null, p_body: "Hi", p_from: "support@toprot.org", p_from_options: options });
    expect(r.from).toBe("billing@toprot.org");
    expect((await q("select from_email from public.support_messages where id = $1", [r.message_id]))[0].from_email).toBe("billing@toprot.org");

    const random = await db.rpc("support_ingest", { p_msg: { mailbox: "random@toprot.org", from_email: "who@x.org", subject: "Hey", body: "?", message_id: `<${randomUUID()}@x>` } });
    expect((await db.rpc("admin_support_begin_send", { p_actor: owner, p_thread: random.thread_id, p_to: null, p_subject: null, p_body: "Hi", p_from: "support@toprot.org", p_from_options: options })).from).toBe("support@toprot.org");

    const fresh = await db.rpc("admin_support_begin_send", { p_actor: owner, p_thread: null, p_to: "new@x.org", p_subject: "Hello", p_body: "Hi", p_from: "hello@toprot.org", p_from_options: options });
    expect((await q("select mailbox from public.support_threads where id = $1", [fresh.thread_id]))[0].mailbox).toBe("hello@toprot.org");
    await db.rpcFails("admin_support_begin_send", { p_actor: owner, p_thread: null, p_to: "new@x.org", p_subject: "Hello", p_body: "Hi", p_from: "ceo@toprot.org", p_from_options: options }, "invalid_sender");
  });
});

describe("browser roles", () => {
  it("cannot call any group email function or read the tables", async () => {
    const fns = await q(`select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and (p.proname like 'broadcast\\_%' or p.proname like 'admin\\_broadcast%' or p.proname like 'email\\_unsubscribe%'
                                or p.proname in ('admin_support_begin_send', 'collab_email_quota'))`);
    expect(fns.length).toBeGreaterThanOrEqual(15);
    for (const { sig } of fns) {
      for (const role of ["anon", "authenticated"]) {
        expect((await q("select has_function_privilege($1, $2, 'execute') as ok", [role, sig]))[0].ok, `${role} ${sig}`).toBe(false);
      }
    }
    await expect(db.asRole("authenticated", ann, "select * from public.broadcast_recipients")).rejects.toThrow(/permission denied/);
    await expect(db.asRole("anon", null, "select * from public.broadcasts")).rejects.toThrow(/permission denied/);
  });
});
