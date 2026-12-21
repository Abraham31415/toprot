import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270121090000_dc_public_link.sql: public links with a consent text, a cap, a closing date and a per-address rate limit, reachable
// only from the server.
let db: AdminDb;
const { person, project, asWrite, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

async function form(owner: string) {
  const study = await project(owner);
  const [{ r: q }] = await asWrite(owner, "select public.save_study_questionnaire($1, null, 'Survey', $2::jsonb, 1, null, array['q1'], null) as r",
    [study, JSON.stringify({ v: 1, title: "Survey", language: "", rows: [] })]);
  const [{ r: f }] = await asWrite(owner, "select public.dc_publish_form($1, $2) as r", [study, q.questionnaire_id]);
  return { study, id: f.id as string };
}
const setLink = (user: string, f: string, on: boolean, consent: string | null, max: number | null = null, closes: string | null = null) =>
  asWrite(user, "select public.dc_set_public_link($1, $2, $3, $4, $5::date) as r", [f, on, consent, max, closes]).then((x) => x[0].r as { token: string; on: boolean });
const submit = (token: string, hash = "a".repeat(64)) => db.pool.query("select public.dc_public_submit($1, $2::jsonb, $3) as r", [token, JSON.stringify({ q1: "1" }), hash]);

describe("public survey links", () => {
  it("needs consent text, keeps its token, and saves public responses with consent", async () => {
    const owner = await person("Owner");
    const f = await form(owner.id);
    await expect(setLink(owner.id, f.id, true, "  ")).rejects.toThrow(/consent_required/);
    const { token } = await setLink(owner.id, f.id, true, "Please take part.");
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect((await db.pool.query("select public.dc_public_form($1) as r", [token])).rows[0].r).toMatchObject({ title: "Survey", consent: "Please take part.", closed: null });
    await submit(token);
    expect((await db.pool.query("select source, consented, entered_by, record_number from public.dc_responses where form_id = $1", [f.id])).rows).toEqual([{ source: "public", consented: true, entered_by: null, record_number: 1 }]);
    await setLink(owner.id, f.id, false, "Please take part.");
    expect((await db.pool.query("select public.dc_public_form($1) as r", [token])).rows[0].r).toBeNull();
    expect((await setLink(owner.id, f.id, true, "Please take part.")).token).toBe(token);
  });

  it("stops at the cap, after the closing date and after 20 answers an hour from one address", async () => {
    const owner = await person("Owner");
    const f = await form(owner.id);
    const { token } = await setLink(owner.id, f.id, true, "Consent", 1);
    await submit(token);
    await expect(submit(token, "b".repeat(64))).rejects.toThrow(/form_full/);
    await setLink(owner.id, f.id, true, "Consent", null, "2020-01-01");
    await expect(submit(token)).rejects.toThrow(/form_closed/);
    await setLink(owner.id, f.id, true, "Consent", null, null);
    await db.pool.query("insert into public.dc_public_hits (form_id, address_hash) select $1, $2 from generate_series(1, 20)", [f.id, "c".repeat(64)]);
    await expect(submit(token, "c".repeat(64))).rejects.toThrow(/too_many/);
    await submit(token, "d".repeat(64));
  });

  it("cannot be reached from the browser", async () => {
    const owner = await person("Owner");
    const f = await form(owner.id);
    const { token } = await setLink(owner.id, f.id, true, "Consent");
    await expect(as(owner.id, "select public.dc_public_form($1)", [token])).rejects.toThrow(/permission denied/);
    await expect(db.asRole("anon", null, "select public.dc_public_submit($1, '{}'::jsonb, $2)", [token, "a".repeat(64)])).rejects.toThrow(/permission denied/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270121090000_dc_public_link.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
