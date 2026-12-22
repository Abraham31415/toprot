import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270115090000_conceptual_framework.sql: protocol_versions.conceptual_framework, saved, snapshotted and restored like other fields.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;

describe("conceptual framework", () => {
  it("saves the framework, then snapshots and restores it", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    const fw = { boxes: [{ id: "a", label: "Age", group: "independent", x: 20, y: 56 }], arrows: [], titles: { independent: "Exposures" } };
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r",
      [v, JSON.stringify({ conceptual_framework: {} }), JSON.stringify({ conceptual_framework: fw })]);
    expect(ok.r).toEqual({ ok: true });
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set conceptual_framework = '{}' where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect((await db.pool.query("select conceptual_framework from public.protocol_versions where id = $1", [v])).rows[0].conceptual_framework).toEqual(fw);
  });

  it("refuses a value that is not an object, and runs again safely", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await expect(db.pool.query("update public.protocol_versions set conceptual_framework = '[]' where id = $1", [v])).rejects.toThrow(/conceptual_framework_check/);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270115090000_conceptual_framework.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
