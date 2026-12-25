import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270316090000_protocol_full_document.sql: the front matter, limitations, dissemination, budget, work plan and extra appendices,
// saved, snapshotted and restored like every other protocol field, with their shapes and sizes guarded.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const row = async (v: string) =>
  (await db.pool.query("select front_matter, study_limitations, dissemination_plan, budget, work_plan, extra_appendices from public.protocol_versions where id = $1", [v])).rows[0];

describe("full protocol document fields", () => {
  it("start empty, save, and come back from a snapshot", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const v = await draftOf(study);
    expect(await row(v)).toEqual({ front_matter: {}, study_limitations: null, dissemination_plan: null, budget: {}, work_plan: {}, extra_appendices: [] });
    const patch = {
      front_matter: { registration_number: "2025/HD07/1U", supervisors: [{ name: "Dr. A" }] },
      study_limitations: "Cross-sectional.", dissemination_plan: "Department seminar.",
      budget: { currency: "UGX", items: [{ item: "Transport", quantity: 2, unit_cost: 5000 }] },
      work_plan: { activities: [{ activity: "Data collection", start: "2027-01", end: "2027-03" }] },
      extra_appendices: [{ title: "LOCS III", text: "Grades." }],
    };
    const base = { front_matter: {}, study_limitations: null, dissemination_plan: null, budget: {}, work_plan: {}, extra_appendices: [] };
    const [ok] = await asWrite(owner.id, "select public.save_protocol_section($1, $2::jsonb, $3::jsonb) as r", [v, JSON.stringify(base), JSON.stringify(patch)]);
    expect(ok.r).toEqual({ ok: true });
    expect(await row(v)).toEqual(patch);
    const [{ id: snap }] = await asWrite(owner.id, "select public.snapshot_protocol($1, 'Before') as id", [v]);
    await db.pool.query("update public.protocol_versions set front_matter = '{}', budget = '{}', extra_appendices = '[]', study_limitations = null where id = $1", [v]);
    await asWrite(owner.id, "select public.restore_protocol_snapshot($1)", [snap]);
    expect(await row(v)).toEqual(patch);
  });

  it("refuses the wrong shape", async () => {
    const owner = await person("Owner");
    const v = await draftOf(await project(owner.id));
    await expect(db.pool.query("update public.protocol_versions set front_matter = '[]' where id = $1", [v])).rejects.toThrow(/front_matter_check/);
    await expect(db.pool.query("update public.protocol_versions set extra_appendices = '{}' where id = $1", [v])).rejects.toThrow(/extra_appendices_check/);
    await expect(db.pool.query("update public.protocol_versions set study_limitations = repeat('x', 20001) where id = $1", [v])).rejects.toThrow(/study_limitations_check/);
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270316090000_protocol_full_document.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
