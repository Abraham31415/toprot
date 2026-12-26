import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270321090000_prisma_scr_and_p_checklists.sql: marks can be saved against PRISMA-ScR and PRISMA-P.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

describe("PRISMA-ScR and PRISMA-P checklists", () => {
  it("saves marks against both and still refuses unknown checklists", async () => {
    const owner = await h.person("Owner", "pro");
    const study = await h.project(owner.id, "Scoping review");
    const mark = (checklist: string) => h.asWrite(owner.id, "insert into reporting_checklist_items (study_id, checklist, item_key, status, updated_by) values ($1, $2, '1', 'reported', $3)", [study, checklist, owner.id]);
    await mark("prisma_scr");
    await mark("prisma_p");
    await expect(mark("moose")).rejects.toThrow(/checklist_check/);
    expect(await h.as(owner.id, "select checklist from reporting_checklist_items where study_id = $1 order by checklist", [study])).toEqual([{ checklist: "prisma_p" }, { checklist: "prisma_scr" }]);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270321090000_prisma_scr_and_p_checklists.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
