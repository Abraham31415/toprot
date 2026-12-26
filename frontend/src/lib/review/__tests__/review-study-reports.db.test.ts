/* eslint-disable @typescript-eslint/no-explicit-any -- rows from pg are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270318090000_review_study_reports.sql: reports linked to their study, collections found by other methods,
// and merging duplicates keeps the links.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });
const q = async (sql: string, params: unknown[] = []) => (await db.pool.query(sql, params)).rows as any[];

async function setup() {
  const owner = await h.person("Owner", "pro");
  const study = await h.project(owner.id, "Review");
  const viewer = await h.person("Viewer"); await h.join(owner.id, study, viewer, "viewer");
  const ref = async (title: string) => (await q("insert into study_references (study_id, identifier_type, title) values ($1, 'manual', $2) returning id", [study, title]))[0].id as string;
  return { owner, viewer, study, a: await ref("Trial main paper"), b: await ref("Trial follow-up"), c: await ref("Conference abstract") };
}
const link = (user: string, study: string, ref: string, main: string) =>
  h.asWrite(user, "insert into review_report_links (study_id, reference_id, main_reference_id, linked_by) values ($1, $2, $3, $4)", [study, ref, main, user]);
const links = (study: string) => q("select reference_id, main_reference_id from review_report_links where study_id = $1 order by reference_id", [study]);
const merge = (user: string, study: string, keep: string, remove: string[]) =>
  h.asWrite(user, "select public.study_references_merge($1, $2, $3::uuid[], '[]'::jsonb)", [study, keep, remove]);

describe("reports of the same study", () => {
  it("lets owners and editors link a report to its study, and members read the links", async () => {
    const s = await setup();
    await link(s.owner.id, s.study, s.b, s.a);
    await expect(link(s.viewer.id, s.study, s.c, s.a)).rejects.toThrow();
    const stranger = await h.person("Stranger");
    expect(await h.as(stranger.id, "select * from review_report_links where study_id = $1", [s.study])).toHaveLength(0);
    expect(await h.as(s.viewer.id, "select * from review_report_links where study_id = $1", [s.study])).toHaveLength(1);
    await expect(q("insert into review_report_links (study_id, reference_id, main_reference_id) values ($1, $2, $2)", [s.study, s.a])).rejects.toThrow(/not_self/);
  });
  it("marks a collection as found by other methods", async () => {
    const s = await setup();
    const [c] = await q("insert into reference_collections (study_id, name, other_methods) values ($1, 'Citation searching', true) returning other_methods", [s.study]);
    expect(c.other_methods).toBe(true);
  });
  it("keeps links when duplicates are merged, and never ties a report to itself", async () => {
    const s = await setup();
    await link(s.owner.id, s.study, s.b, s.c); // b belongs to the study whose main report is c
    await merge(s.owner.id, s.study, s.a, [s.c]); // c is a duplicate of a: b now belongs to a
    expect(await links(s.study)).toEqual([{ reference_id: s.b, main_reference_id: s.a }]);
    await merge(s.owner.id, s.study, s.a, [s.b]); // b itself was a duplicate of a: no link from a to itself
    expect(await links(s.study)).toEqual([]);
  });
  it("moves a duplicate's own link to the kept reference, except one to the kept reference", async () => {
    const s = await setup();
    const d = (await q("insert into study_references (study_id, identifier_type, title) values ($1, 'manual', 'Abstract copy') returning id", [s.study]))[0].id as string;
    await link(s.owner.id, s.study, s.c, s.a); // c belongs to a
    await link(s.owner.id, s.study, d, s.c);   // a stray link from d to c
    await merge(s.owner.id, s.study, s.b, [s.c, d]); // c and d are duplicates of b
    expect(await links(s.study)).toEqual([{ reference_id: s.b, main_reference_id: s.a }]);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270318090000_review_study_reports.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
