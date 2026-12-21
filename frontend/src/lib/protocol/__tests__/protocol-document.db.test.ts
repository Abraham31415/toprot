import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270116090000_protocol_document.sql: the Study protocol template, and protocol_versions.protocol_document_id saved, snapshotted and
// restored like other protocol fields, only ever pointing at a document of the same project.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const protocolDoc = async (study: string) =>
  (await db.pool.query("insert into public.manuscripts (study_id, title, template) values ($1, 'Protocol', 'protocol') returning id", [study])).rows[0].id as string;
const linkOf = async (v: string) => (await db.pool.query("select protocol_document_id from public.protocol_versions where id = $1", [v])).rows[0].protocol_document_id;

describe("protocol document link", () => {
  it("saves the link, then snapshots and restores it", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const v = await draftOf(study);
    const doc = await protocolDoc(study);
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ protocol_document_id: null }), JSON.stringify({ protocol_document_id: doc })]);
    expect(ok.r).toEqual({ ok: true });
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set protocol_document_id = null where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect(await linkOf(v)).toBe(doc);
  });

  it("refuses a document from another project, and drops a link to a deleted one", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const other = await project(owner.id);
    const v = await draftOf(study);
    await expect(db.pool.query("update public.protocol_versions set protocol_document_id = $2 where id = $1", [v, await protocolDoc(other)])).rejects.toThrow(/protocol_document_not_in_study/);
    await db.pool.query("update public.protocol_versions set protocol_document_id = gen_random_uuid() where id = $1", [v]);
    expect(await linkOf(v)).toBeNull();
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270116090000_protocol_document.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
