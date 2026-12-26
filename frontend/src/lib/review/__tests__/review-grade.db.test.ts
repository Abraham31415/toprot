import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270320090000_review_grade.sql: GRADE outcomes that members read and owners and editors write.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

const add = (user: string, study: string, name: string, extra = "") =>
  h.asWrite(user, `insert into review_grade_outcomes (study_id, name, updated_by${extra ? ", domains" : ""}) values ($1, $2, $3${extra ? ", $4" : ""}) returning id`, extra ? [study, name, user, extra] : [study, name, user]);

describe("GRADE outcomes", () => {
  it("lets editors write and viewers only read", async () => {
    const owner = await h.person("Owner", "pro");
    const study = await h.project(owner.id, "Review");
    const viewer = await h.person("Viewer"); await h.join(owner.id, study, viewer, "viewer");
    const stranger = await h.person("Stranger");
    await add(owner.id, study, "Visual acuity", JSON.stringify({ rob: { level: "serious", reason: "Open label" } }));
    expect(await h.as(viewer.id, "select name, importance, start from review_grade_outcomes where study_id = $1", [study])).toEqual([{ name: "Visual acuity", importance: "critical", start: "high" }]);
    expect(await h.as(stranger.id, "select id from review_grade_outcomes where study_id = $1", [study])).toHaveLength(0);
    await expect(add(viewer.id, study, "IOP")).rejects.toThrow();
  });
  it("keeps the values in range", async () => {
    const owner = await h.person("Owner2", "pro");
    const study = await h.project(owner.id, "Review 2");
    await expect(add(owner.id, study, "  ")).rejects.toThrow();
    await expect(h.asWrite(owner.id, "insert into review_grade_outcomes (study_id, name, importance, updated_by) values ($1, 'x', 'vital', $2)", [study, owner.id])).rejects.toThrow();
    await expect(h.asWrite(owner.id, "insert into review_grade_outcomes (study_id, name, assumed_risk, updated_by) values ($1, 'x', 1200, $2)", [study, owner.id])).rejects.toThrow();
    await expect(h.asWrite(owner.id, "insert into review_grade_outcomes (study_id, name, domains, updated_by) values ($1, 'x', '[]', $2)", [study, owner.id])).rejects.toThrow();
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270320090000_review_grade.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
