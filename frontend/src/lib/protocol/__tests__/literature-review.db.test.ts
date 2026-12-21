import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270114090000_literature_review.sql: the literature review template, and protocol_versions.literature_review_id saved, snapshotted
// and restored like other protocol fields, only ever pointing at a document of the same project.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const review = async (study: string) =>
  (await db.pool.query("insert into public.manuscripts (study_id, title, template) values ($1, 'Literature review', 'literature_review') returning id", [study])).rows[0].id as string;
const linkOf = async (v: string) => (await db.pool.query("select literature_review_id from public.protocol_versions where id = $1", [v])).rows[0].literature_review_id;

describe("literature review link", () => {
  it("saves the link, then snapshots and restores it", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const v = await draftOf(study);
    const doc = await review(study);
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ literature_review_id: null }), JSON.stringify({ literature_review_id: doc })]);
    expect(ok.r).toEqual({ ok: true });
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set literature_review_id = null where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect(await linkOf(v)).toBe(doc);
  });

  it("refuses a document from another project, and drops a link to a deleted one", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const other = await project(owner.id);
    const v = await draftOf(study);
    await expect(db.pool.query("update public.protocol_versions set literature_review_id = $2 where id = $1", [v, await review(other)])).rejects.toThrow(/literature_review_not_in_study/);
    await db.pool.query("update public.protocol_versions set literature_review_id = gen_random_uuid() where id = $1", [v]);
    expect(await linkOf(v)).toBeNull();
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270114090000_literature_review.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
