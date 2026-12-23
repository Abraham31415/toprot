/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270222090000_dc_collectors.sql: collectors, form assignments, double entry and the cross-check, on plans with team tools.
let db: AdminDb;
const { person, subscribe, project, join, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function openForm(owner: string, study: string) {
  const [{ r: q }] = await asWrite(owner, "select public.save_study_questionnaire($1, null, 'Baseline', $2::jsonb, 1, null, array['q1'], null) as r",
    [study, JSON.stringify({ v: 1, title: "Baseline", language: "", rows: [] })]);
  const [{ r: f }] = await asWrite(owner, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
  return f.id as string;
}
const call = (user: string, sql: string, params: unknown[] = []) => asWrite(user, sql, params).then((x) => x[0]?.r);
const submit = (user: string, form: string, answers: unknown) => call(user, "select public.dc_submit_response($1, $2::jsonb) as r", [form, JSON.stringify(answers)]);
async function advanced(name: string) { const p = await person(name); await subscribe(p.id, "advanced"); return p; }
async function collector(owner: string, study: string, who: { id: string; email: string }, form?: string, target: number | null = null) {
  const inv = await call(owner, "select public.dc_collector_invite($1, $2, 'Field worker') as r", [study, who.email.toUpperCase()]);
  await call(who.id, "select public.dc_collector_accept($1) as r", [inv.token]);
  if (form) await call(owner, "select public.dc_assign_form($1, $2, true, $3) as r", [form, inv.id, target]);
  return inv.id as string;
}

describe("collectors", () => {
  it("are for plans with team tools only", async () => {
    const owner = await person("Owner", "pro"), who = await person("Collector");
    const study = await project(owner.id);
    await expect(call(owner.id, "select public.dc_collector_invite($1, $2) as r", [study, who.email])).rejects.toThrow(/needs_team_tools/);
    const [{ r }] = await as(owner.id, "select public.dc_team_tools($1) as r", [study]);
    expect(r).toBe(false);
  });

  it("accept only with the invited email, then enter data on assigned forms and see nothing else", async () => {
    const owner = await advanced("Owner"), who = await person("Collector"), other = await person("Other");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    const inv = await call(owner.id, "select public.dc_collector_invite($1, $2) as r", [study, who.email]);
    expect(inv.token).toMatch(/^[0-9a-f]{64}$/);
    expect((await as(other.id, "select public.dc_collector_preview($1) as r", [inv.token]))[0].r).toMatchObject({ state: "wrong_account" });
    await expect(call(other.id, "select public.dc_collector_accept($1) as r", [inv.token])).rejects.toThrow(/invitation_invalid/);
    expect((await as(who.id, "select public.dc_collector_preview($1) as r", [inv.token]))[0].r).toMatchObject({ state: "pending", study_title: "Study" });
    await call(who.id, "select public.dc_collector_accept($1) as r", [inv.token]);
    // Not assigned yet: no entry.
    await expect(submit(who.id, form, { q1: "1" })).rejects.toThrow(/not_allowed/);
    await call(owner.id, "select public.dc_assign_form($1, $2, true, 30) as r", [form, inv.id]);
    expect(await submit(who.id, form, { q1: "1" })).toMatchObject({ record_number: 1 });
    await submit(owner.id, form, { q1: "2" });
    // The collector reads only their own form view, never the project's rows.
    expect((await as(who.id, "select count(*)::int as n from public.dc_responses where form_id = $1", [form]))[0].n).toBe(0);
    expect((await as(who.id, "select public.can_read_study($1) as r", [study]))[0].r).toBe(false);
    const [{ r: view }] = await as(who.id, "select public.dc_collector_form($1) as r", [form]);
    expect(view).toMatchObject({ title: "Baseline", target: 30, mine: [{ record_number: 1 }] });
    const [{ r: mine }] = await as(who.id, "select public.dc_my_collection() as r");
    expect(mine).toEqual([expect.objectContaining({ form_id: form, entered: 1, target: 30, paused: false })]);
    const [{ r: list }] = await as(owner.id, "select public.dc_form_collectors($1) as r", [form]);
    expect(list).toEqual([expect.objectContaining({ email: who.email, status: "active", assigned: true, entered: 1 })]);
    // The token hash is not readable by members.
    await expect(as(owner.id, "select token_hash from public.dc_collectors")).rejects.toThrow(/permission denied/);
  });

  it("pause when the plan loses team tools, and go when removed", async () => {
    const owner = await advanced("Owner"), who = await person("Collector");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    const id = await collector(owner.id, study, who, form);
    await db.pool.query("update public.ai_subscriptions set plan = 'pro' where user_id = $1", [owner.id]);
    await expect(submit(who.id, form, { q1: "1" })).rejects.toThrow(/not_allowed/);
    expect((await as(who.id, "select public.dc_my_collection() as r"))[0].r[0]).toMatchObject({ paused: true });
    await db.pool.query("update public.ai_subscriptions set plan = 'advanced' where user_id = $1", [owner.id]);
    await submit(who.id, form, { q1: "1" });
    await call(owner.id, "select public.dc_collector_remove($1) as r", [id]);
    await expect(submit(who.id, form, { q1: "1" })).rejects.toThrow(/not_allowed/);
    expect((await db.pool.query("select count(*)::int as n from public.dc_responses where form_id = $1", [form])).rows[0].n).toBe(1);
  });

  it("cannot be someone already on the project", async () => {
    const owner = await advanced("Owner"), editor = await person("Editor");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    await expect(call(owner.id, "select public.dc_collector_invite($1, $2) as r", [study, editor.email])).rejects.toThrow(/already_member/);
  });
});

describe("double entry", () => {
  it("verifies matching second entries and sends differences to the cross-check", async () => {
    const owner = await advanced("Owner"), a = await person("First"), b = await person("Second");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    await collector(owner.id, study, a, form);
    await collector(owner.id, study, b, form);
    await call(owner.id, "select public.dc_set_double_entry($1, true) as r", [form]);
    const r1 = await submit(a.id, form, { q1: "yes", age: "34" });
    const r2 = await submit(a.id, form, { q1: "no", age: "40" });
    // The first person cannot enter their own record again; the queue hides it from them.
    expect((await as(a.id, "select public.dc_second_entry_queue($1) as r", [form]))[0].r).toEqual([]);
    await expect(call(a.id, "select public.dc_second_entry_save($1, $2::jsonb) as r", [r1.id, JSON.stringify({ q1: "yes" })])).rejects.toThrow(/same_person/);
    const queue = (await as(b.id, "select public.dc_second_entry_queue($1) as r", [form]))[0].r;
    expect(queue.map((q: any) => q.record_number)).toEqual([1, 2]);
    expect(await call(b.id, "select public.dc_second_entry_save($1, $2::jsonb) as r", [r1.id, JSON.stringify({ q1: "yes", age: "34" })])).toEqual({ matched: true, differences: 0 });
    expect(await call(b.id, "select public.dc_second_entry_save($1, $2::jsonb) as r", [r2.id, JSON.stringify({ q1: "no", age: "41" })])).toEqual({ matched: false, differences: 1 });
    await expect(call(b.id, "select public.dc_second_entry_save($1, $2::jsonb) as r", [r2.id, JSON.stringify({ q1: "no" })])).rejects.toThrow(/already_entered/);

    await expect(as(a.id, "select public.dc_cross_check($1) as r", [form])).rejects.toThrow(/not_allowed/);
    const [{ r: check }] = await as(owner.id, "select public.dc_cross_check($1) as r", [form]);
    expect(check).toMatchObject({ complete: 2, verified: 1, waiting: 0, mismatches: [{ record_number: 2, differences: { age: { first: "40", second: "41" } } }] });
    await expect(call(owner.id, "select public.dc_resolve_check($1, '{}'::jsonb) as r", [r2.id])).rejects.toThrow(/unresolved/);
    expect(await call(owner.id, "select public.dc_resolve_check($1, $2::jsonb, null) as r", [r2.id, JSON.stringify({ age: "41" })])).toEqual({ changed: 1 });
    const row = (await db.pool.query("select answers, verified_at, verified_by from public.dc_responses where id = $1", [r2.id])).rows[0];
    expect(row.answers).toEqual({ q1: "no", age: "41" });
    expect(row.verified_by).toBe(owner.id);
    const audit = (await db.pool.query("select action, changes, reason from public.dc_response_audit where response_id = $1", [r2.id])).rows;
    expect(audit).toEqual([{ action: "verify", changes: { age: { from: "40", to: "41" } }, reason: "Double entry cross-check" }]);
    expect((await as(owner.id, "select public.dc_cross_check($1) as r", [form]))[0].r).toMatchObject({ verified: 2, mismatches: [] });
  });

  it("needs team tools to switch on", async () => {
    const owner = await person("Owner", "pro");
    const study = await project(owner.id);
    const form = await openForm(owner.id, study);
    await expect(call(owner.id, "select public.dc_set_double_entry($1, true) as r", [form])).rejects.toThrow(/needs_team_tools/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270222090000_dc_collectors.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
