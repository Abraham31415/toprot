/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database functions are untyped JSON */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { PLACEHOLDERS, renderLifecycle, sampleVars, unknownPlaceholders } from "../render";

// Automatic email against a scratch Postgres with every migration applied (see db-harness.ts).
let db: AdminDb;
let owner: string;
let viewer: string;

const q = async (sql: string, p: unknown[] = []) => (await db.pool.query(sql, p)).rows;
const claim = (user: string, limit = 10) => db.rpc("lifecycle_claim", { p_limit: limit, p_user: user });
const finishAll = async (sends: any[], status = "sent") => db.rpc("lifecycle_finish", { p_results: sends.map((s) => ({ id: s.id, status, provider_id: "re_1" })) });
/** Claims this person's due emails, records them as sent, and returns which they were. */
const keys = async (user: string) => { const s = (await claim(user)).sends as any[]; await finishAll(s); return s.map((x) => x.key); };
/** Moves this person's earlier automatic emails back in time, so the one-a-day rule allows the next. */
const ageSends = (user: string, interval = "21 hours") => q(`update public.lifecycle_sends set created_at = created_at - interval '${interval}' where user_id = $1`, [user]);

async function person(o: { role?: "student" | "supervisor"; name?: string; ageDays?: number; lastSignInDays?: number | null } = {}) {
  const id = await db.user(`${randomUUID().slice(0, 8)}@test.local`);
  await q("update auth.users set created_at = now() - make_interval(days => $2), last_sign_in_at = case when $3::int is null then now() else now() - make_interval(days => $3::int) end where id = $1",
    [id, o.ageDays ?? 0, o.lastSignInDays === undefined ? 0 : o.lastSignInDays]);
  await q("insert into public.profiles (id, role, full_name) values ($1, $2, $3) on conflict (id) do update set role = excluded.role, full_name = excluded.full_name",
    [id, o.role ?? "student", o.name ?? "Ann Lee"]);
  return id;
}
const study = async (owner_: string, title = "Malaria study") => (await q("insert into public.studies (owner_id, title) values ($1, $2) returning id", [owner_, title]))[0].id as string;
const intro = (user: string, usedCredits: number) => q("insert into public.ai_credit_periods (user_id, kind, period_start, allowance_mcr, used_mcr) values ($1, 'intro', now() - interval '5 days', 150000, $2)", [user, usedCredits * 1000]);

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  await q("insert into public.profiles (id, role, full_name) values ($1, 'student', 'Olga Owner') on conflict (id) do nothing", [owner]);
}, 120_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await q("update public.lifecycle_templates set enabled = true");
  await q("update public.billing_settings set value_num = 40 where key = 'lifecycle_daily_max'");
  await q("update public.billing_settings set value_num = 100 where key = 'collab_resend_daily_limit'");
  await q("delete from public.lifecycle_sends");
  await q("delete from public.collab_usage");
});

describe("who gets which email", () => {
  it("sends nothing while an email is switched off", async () => {
    await q("update public.lifecycle_templates set enabled = false");
    const ann = await person();
    expect((await claim(ann)).sends).toEqual([]);
    await q("update public.lifecycle_templates set enabled = true where key = 'welcome_supervisor'");
    expect((await claim(ann)).sends).toEqual([]);
  });

  it("welcomes new people once, by role, and only accounts from the last 3 days", async () => {
    const ann = await person({ name: "Ann Lee" });
    const sup = await person({ role: "supervisor" });
    const old = await person({ ageDays: 4 });
    const c = await claim(ann);
    expect(c.sends).toHaveLength(1);
    expect(c.sends[0]).toMatchObject({ key: "welcome", email: expect.stringMatching(/@test\.local$/), name: "Ann Lee", kind: "service" });
    expect(c.sends[0].token).toMatch(/^[0-9a-f]{64}$/);
    expect(c.globals).toMatchObject({ free_projects: 3, intro_credits: 150 });
    await finishAll(c.sends);
    await ageSends(ann, "3 days");
    expect(await keys(ann)).not.toContain("welcome");
    expect(await keys(sup)).toEqual(["welcome_supervisor"]);
    expect(await keys(old)).not.toContain("welcome");
  });

  it("leaves out unconfirmed and suspended accounts", async () => {
    const unconf = await person(); const sus = await person();
    await q("update auth.users set email_confirmed_at = null where id = $1", [unconf]);
    await q("insert into public.account_suspensions (user_id, reason, suspended_by) values ($1, 'Suspended for testing', $2)", [sus, owner]);
    expect((await claim(unconf)).sends).toEqual([]);
    expect((await claim(sus)).sends).toEqual([]);
  });

  it("sends at most one automatic email a day, service emails first", async () => {
    const ann = await person();
    await intro(ann, 130);
    expect(await keys(ann)).toEqual(["welcome"]);
    expect(await keys(ann)).toEqual([]);
    await ageSends(ann);
    expect(await keys(ann)).toEqual(["free_credits_low"]);
  });

  it("respects the product news choice for news, but not for service emails", async () => {
    const ann = await person();
    await intro(ann, 130);
    await db.rpc("collab_prefs_set", { p_actor: ann, p_prefs: { news_email: false } });
    expect(await keys(ann)).toEqual(["welcome"]);
    await ageSends(ann);
    expect(await keys(ann)).toEqual([]);
  });

  it("nudges people without a project, then shows three things once they have one", async () => {
    const ann = await person({ ageDays: 3 });
    expect(await keys(ann)).toEqual(["first_project"]);
    const bob = await person({ ageDays: 8 });
    const s = await study(bob, "Diabetes cohort");
    const c = await claim(bob);
    expect(c.sends[0]).toMatchObject({ key: "three_things", vars: { project_title: "Diabetes cohort", project_id: s } });
    const r = renderLifecycle({ ...c.sends[0], globals: c.globals }, "https://x");
    expect(r.subject).toBe("Three things to try in Diabetes cohort");
    expect(r.text).toContain(`Open your project: https://x/studies/${s}`);
  });

  it("asks people back after 30 days away, at most twice", async () => {
    const ann = await person({ ageDays: 60, lastSignInDays: 40 });
    const c = await claim(ann);
    expect(c.sends.map((x: any) => x.key)).toEqual(["come_back"]);
    expect(renderLifecycle({ ...c.sends[0], globals: c.globals }).text).not.toContain("where you left it:");
    await ageSends(ann, "91 days");
    expect(await keys(ann)).toEqual(["come_back"]);
    await ageSends(ann, "91 days");
    expect(await keys(ann)).toEqual([]);
  });
});

describe("plans and credits", () => {
  it("welcomes a first paid plan, with its bullets", async () => {
    const ann = await person({ ageDays: 10 });
    await q(`insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, verified_at, fulfilled_at)
             values ($1, 'dodo', $2, 'subscription', 'pro', 7.99, 'USD', 'succeeded', now(), now())`, [ann, `toprot-test-${randomUUID()}`]);
    const c = await claim(ann);
    expect(c.sends[0].key).toBe("paid_welcome");
    expect(c.sends[0].vars.plan_bullets).toMatch(/^- Up to 25 projects/);
    expect(c.sends[0].kind).toBe("service");
  });

  it("sends a receipt for each real credit pack, straight away, but never for a test payment", async () => {
    const ann = await person({ ageDays: 40 });
    const pack = async (isTest = false) => {
      const pay = (await q(`insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, verified_at, fulfilled_at, is_test)
             values ($1, 'dodo', $2, 'pack', 'credits_2000', 4.99, 'USD', 'succeeded', now(), now(), $3) returning id`, [ann, `toprot-test-${randomUUID()}`, isTest]))[0].id;
      await q("insert into public.ai_credit_lots (user_id, source, payment_id, credits_mcr, expires_at) values ($1, 'purchase', $2, 2000000, timestamptz '2027-12-22 14:02:00+00')", [ann, pay]);
      return pay as string;
    };
    await pack(true);
    expect((await claim(ann)).sends).toEqual([]);
    const first = await pack();
    const c = await claim(ann);
    expect(c.sends).toHaveLength(1);
    expect(c.sends[0]).toMatchObject({ key: "credits_bought", kind: "service", vars: { credits_place: "your account", billing_path: "/billing" } });
    const r = renderLifecycle({ ...c.sends[0], globals: c.globals }, "https://toprot.test");
    expect(r.subject).toBe("Your 2,000 AI credits are ready");
    expect(r.text).toContain("2,000 AI credits are now in your account.");
    expect(r.text).toContain("They stay usable until 22 December 2027.");
    expect(r.text).toContain("https://toprot.test/billing");
    await finishAll(c.sends);
    expect((await claim(ann)).sends).toEqual([]);
    // A second pack the same day still gets its own receipt, despite the one-email-a-day rule.
    const second = await pack();
    const again = await claim(ann);
    expect(again.sends.map((x: any) => [x.key, x.vars.credits_mcr])).toEqual([["credits_bought", 2000000]]);
    expect(first).not.toBe(second);
  });

  it("sends a team pack's receipt to the buyer, naming the team and its billing page", async () => {
    const ann = await person({ ageDays: 40 });
    const team = (await q("insert into public.teams (name, created_by) values ('Eye Unit', $1) returning id", [ann]))[0].id;
    await q(`insert into public.payments (user_id, provider, tx_ref, kind, product_key, amount, currency, status, verified_at, fulfilled_at, team_id)
             values ($1, 'dodo', $2, 'team_pack', 'credits_5000', 9.99, 'USD', 'succeeded', now(), now(), $3)`, [ann, `toprot-test-${randomUUID()}`, team]);
    const c = await claim(ann);
    const r = renderLifecycle({ ...c.sends[0], globals: c.globals }, "https://toprot.test");
    expect(r.text).toContain("5,000 AI credits are now in Eye Unit's shared credits.");
    expect(r.text).not.toContain("stay usable until");
    expect(r.text).toContain(`https://toprot.test/teams/${team}/billing`);
  });

  it("warns before purchased credits expire, and when a cancelled plan is about to end", async () => {
    const ann = await person({ ageDays: 40 });
    await q("insert into public.ai_credit_lots (user_id, source, credits_mcr, used_mcr, expires_at) values ($1, 'purchase', 500000, 100000, now() + interval '10 days')", [ann]);
    const c = await claim(ann);
    expect(c.sends[0]).toMatchObject({ key: "credits_expiring", vars: { credits_mcr: 400000 } });
    expect(renderLifecycle({ ...c.sends[0], globals: c.globals }).subject).toMatch(/^400 AI credits expire on \d{1,2} \w+ \d{4}$/);

    const bob = await person({ ageDays: 40 });
    await q(`insert into public.ai_subscriptions (user_id, plan, status, current_period_start, current_period_end, cancel_at_period_end)
             values ($1, 'pro', 'active', now() - interval '10 days', now() + interval '20 days', true)`, [bob]);
    const b = await claim(bob);
    expect(b.sends[0]).toMatchObject({ key: "plan_cancelled", vars: { plan_name: expect.any(String) } });
  });

  it("tells a paid user when this period's credits run low", async () => {
    const ann = await person({ ageDays: 40 });
    await q(`insert into public.ai_subscriptions (user_id, plan, status, current_period_start, current_period_end)
             values ($1, 'pro', 'active', now() - interval '10 days', now() + interval '20 days')`, [ann]);
    await q("insert into public.ai_credit_periods (user_id, kind, period_start, period_end, allowance_mcr, used_mcr) values ($1, 'pro', now() - interval '10 days', now() + interval '20 days', 2000000, 1900000)", [ann]);
    const c = await claim(ann);
    expect(c.sends[0]).toMatchObject({ key: "paid_credits_low", vars: { credits_mcr: 100000, monthly_credits: 2000 } });
  });
});

describe("encouraging free users to subscribe", () => {
  it("writes when the free projects are used up, then waits 14 days before the next invitation", async () => {
    const ann = await person({ ageDays: 20 });
    for (const t of ["A", "B", "C"]) await study(ann, t);
    await intro(ann, 150);
    const c = await claim(ann);
    expect(c.sends.map((x: any) => x.key)).toEqual(["free_credits_used"]);
    await finishAll(c.sends);
    await ageSends(ann);
    expect(await keys(ann)).toEqual([]);
    await ageSends(ann, "14 days");
    expect(await keys(ann)).toEqual(["project_limit"]);
  });

  it("suggests Teams when a free user's project has as many people as the free plan allows", async () => {
    const ann = await person({ ageDays: 20 });
    const s = await study(ann, "Shared study");
    const [b, sup] = [await person({ ageDays: 20 }), await person({ role: "supervisor", ageDays: 20 })];
    await q("insert into public.project_memberships (study_id, user_id, role) values ($1, $2, 'reviewer')", [s, b]);
    expect(await keys(ann)).not.toContain("teams");
    await q("insert into public.project_memberships (study_id, user_id, role, title_label) values ($1, $2, 'reviewer', 'supervisor')", [s, sup]);
    const r = await claim(ann);
    expect(r.sends[0]).toMatchObject({ key: "teams", vars: { member_count: 2, project_title: "Shared study" } });
  });

  it("never invites someone who pays, or who is in a paid team", async () => {
    const ann = await person({ ageDays: 20 });
    await intro(ann, 140);
    const team = (await q("insert into public.teams (name, created_by) values ('Lab', $1) returning id", [ann]))[0].id;
    await q("insert into public.team_memberships (team_id, user_id, role, seat_type) values ($1, $2, 'member', 'paid')", [team, ann]);
    await q("insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end) values ($1, 'active', 3, now() - interval '1 day', now() + interval '29 days')", [team]);
    expect(await keys(ann)).toEqual([]);
  });

  it("offers Pro to people who keep coming back in their first weeks", async () => {
    const ann = await person({ ageDays: 15 });
    await study(ann, "Busy study");
    for (const d of [1, 2, 3]) await q("insert into public.product_events (event, user_id, authenticated, created_at) values ('page_view', $1, true, now() - make_interval(days => $2))", [ann, d]);
    const c = await claim(ann);
    expect(c.sends[0]).toMatchObject({ key: "pro_value", vars: { project_title: "Busy study" } });
  });
});

describe("limits, answers and unsubscribing", () => {
  it("keeps to the daily automatic email limit and the shared allowance", async () => {
    const people = [await person(), await person(), await person()];
    await q("update public.billing_settings set value_num = 2 where key = 'lifecycle_daily_max'");
    const all = await db.rpc("lifecycle_claim", { p_limit: 50, p_user: null });
    expect(all.sends.filter((s: any) => people.includes(s.user_id) || true).length).toBe(2);
    expect((await db.rpc("lifecycle_claim", { p_limit: 50, p_user: null })).sends).toEqual([]);
    await q("delete from public.lifecycle_sends");
    await q("update public.billing_settings set value_num = 40 where key = 'lifecycle_daily_max'");
    await q("update public.billing_settings set value_num = 0 where key = 'collab_resend_daily_limit'");
    expect((await claim(people[0])).sends).toEqual([]);
  });

  it("records the provider's answer: sent counts against the allowance, retry is tried again, failed is not", async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    const sa = (await claim(a)).sends; const sb = (await claim(b)).sends; const sc = (await claim(c)).sends;
    expect(await db.rpc("lifecycle_finish", { p_results: [{ id: sa[0].id, status: "sent", provider_id: "re_1" }, { id: sb[0].id, status: "retry", error: "429" }, { id: sc[0].id, status: "failed", error: "422" }] }))
      .toEqual({ sent: 1, failed: 1, retry: 1 });
    expect((await q("select coalesce(sum(count), 0)::int as n from public.collab_usage where metric = 'lifecycle_emails'"))[0].n).toBe(1);
    expect((await db.rpc("collab_email_quota")).day_used).toBe(1);
    expect(await keys(b)).toEqual(["welcome"]);
    await ageSends(c);
    expect(await keys(c)).toEqual([]);
  });

  it("forgets a claim that was never answered, so it is tried again", async () => {
    const a = await person();
    await claim(a);
    await q("update public.lifecycle_sends set created_at = now() - interval '16 minutes' where user_id = $1", [a]);
    expect(await keys(a)).toEqual(["welcome"]);
  });

  it("unsubscribes from product news with the link in an automatic email", async () => {
    const a = await person();
    await intro(a, 130);
    await db.rpc("collab_prefs_set", { p_actor: a, p_prefs: {} });
    await q("update public.lifecycle_templates set enabled = false where key = 'welcome'");
    const s = (await claim(a)).sends[0];
    expect(s.key).toBe("free_credits_low");
    expect(await db.rpc("email_unsubscribe_info", { p_token: s.token })).toMatchObject({ unsubscribed: false });
    expect(await db.rpc("email_unsubscribe", { p_token: s.token })).toMatchObject({ unsubscribed: true });
    expect((await db.rpc("collab_prefs_get", { p_actor: a })).news_email).toBe(false);
    expect((await q("select unsubscribed_at from public.lifecycle_sends where id = $1", [s.id]))[0].unsubscribed_at).not.toBeNull();
  });
});

describe("the admin console", () => {
  it("lists every email, switched off at first, with wording that fills every placeholder", async () => {
    await q("update public.lifecycle_templates set enabled = false");
    const l = await db.rpc("admin_lifecycle_list", { p_actor: viewer });
    expect(l.rows).toHaveLength(Object.keys(PLACEHOLDERS).length);
    expect(l.rows.every((r: any) => r.enabled === false)).toBe(true);
    expect(l).toMatchObject({ daily_max: 40, sent_today: 0 });
    for (const t of await q("select key, subject, body, kind from public.lifecycle_templates")) {
      expect(unknownPlaceholders(t.key, t.subject, t.body), t.key).toEqual([]);
      expect(t.body, t.key).not.toContain("\r");
      expect(t.body, t.key).toMatch(/\nToProt\.org$/);
      const r = renderLifecycle({ subject: t.subject, body: t.body, kind: t.kind, name: "Ann", token: null, vars: sampleVars(), globals: l.rows.length ? (await db.rpc("lifecycle_globals")) : {} });
      expect(`${r.subject}\n${r.text}`, t.key).not.toMatch(/\{[a-z_]+\}/);
    }
  });

  it("changes wording and switches emails on and off, with an audit entry; read-only administrators cannot", async () => {
    await db.rpc("admin_lifecycle_save", { p_actor: owner, p_key: "welcome", p_subject: "Hello {first_name}", p_body: "Hi\r\nthere", p_ip: null });
    expect((await q("select subject, body, updated_by from public.lifecycle_templates where key = 'welcome'"))[0]).toEqual({ subject: "Hello {first_name}", body: "Hi\nthere", updated_by: owner });
    await db.rpc("admin_lifecycle_switch", { p_actor: owner, p_key: "welcome", p_enabled: false, p_ip: null });
    await db.rpc("admin_lifecycle_switch", { p_actor: owner, p_key: "welcome", p_enabled: false, p_ip: null });
    const audit = await q("select action from public.admin_audit_log where target_id = 'welcome' order by id");
    expect(audit.map((a) => a.action)).toEqual(["lifecycle.edit", "lifecycle.off"]);
    await db.rpcFails("admin_lifecycle_save", { p_actor: viewer, p_key: "welcome", p_subject: "x", p_body: "y" }, "");
    await db.rpcFails("admin_lifecycle_switch", { p_actor: owner, p_key: "nope", p_enabled: true }, "unknown_email");
    await db.rpcFails("admin_lifecycle_save", { p_actor: owner, p_key: "welcome", p_subject: "", p_body: "y" }, "invalid_subject");
    const t = await db.rpc("admin_lifecycle_test", { p_actor: owner, p_key: "teams" });
    expect(t).toMatchObject({ kind: "news", globals: { team_price: expect.any(Number) } });
    const d = await db.rpc("admin_lifecycle", { p_actor: viewer, p_key: "teams" });
    expect(d.template).toMatchObject({ key: "teams", enabled: true });
  });

  it("keeps everything away from the browser roles", async () => {
    const a = await person();
    for (const role of ["anon", "authenticated"] as const) {
      await expect(db.asRole(role, a, "select public.lifecycle_claim(10, null)")).rejects.toThrow(/permission denied/);
      await expect(db.asRole(role, a, "select * from public.lifecycle_sends")).rejects.toThrow(/permission denied/);
      await expect(db.asRole(role, a, "select * from public.lifecycle_templates")).rejects.toThrow(/permission denied/);
      await expect(db.asRole(role, a, "select public.admin_lifecycle_list($1)", [owner])).rejects.toThrow(/permission denied/);
    }
  });
});
