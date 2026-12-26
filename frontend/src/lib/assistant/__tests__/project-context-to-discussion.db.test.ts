import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20270317090000_project_context_to_discussion.sql: the removed Project context page's text moves into Discussion.
const SQL = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270317090000_project_context_to_discussion.sql"), "utf8");
let db: AdminDb;
const h = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

const messages = async (study: string) =>
  (await db.pool.query("select author_id, body, created_at from public.collab_messages where study_id = $1 order by created_at", [study])).rows;
const putContext = (study: string, by: string, body: string, at = "2026-12-01T10:00:00Z") =>
  db.pool.query("insert into public.project_contexts (study_id, body, updated_by, updated_at) values ($1, $2, $3, $4)", [study, body, by, at]);

describe("copying Project context into Discussion", () => {
  it("copies a short context as one message by its last editor, dated when it was saved, and only once", async () => {
    const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
    await putContext(study, owner.id, "  Aims: find out how common it is.\nAbbreviations: DR, diabetic retinopathy  ");
    await db.pool.query(SQL);
    await db.pool.query(SQL);
    const rows = await messages(study);
    expect(rows).toHaveLength(1);
    expect(rows[0].author_id).toBe(owner.id);
    expect(rows[0].body).toBe("From the old Project context page:\n\nAims: find out how common it is.\nAbbreviations: DR, diabetic retinopathy");
    expect(new Date(rows[0].created_at).getTime()).toBeGreaterThanOrEqual(Date.parse("2026-12-01T10:00:00Z"));
    expect(new Date(rows[0].created_at).getTime()).toBeLessThan(Date.parse("2026-12-01T10:00:01Z"));
  });

  it("splits a long context into numbered parts that fit a message and keep every character", async () => {
    const owner = await h.person("Owner2", "pro"); const study = await h.project(owner.id);
    const body = Array.from({ length: 10_000 }, (_, i) => String.fromCharCode(97 + (i % 26))).join("");
    await putContext(study, owner.id, body);
    await db.pool.query(SQL);
    const rows = await messages(study);
    expect(rows.map((r) => r.body.split(":\n\n")[0])).toEqual([1, 2, 3].map((i) => `From the old Project context page (part ${i} of 3)`));
    expect(rows.every((r) => r.body.length <= 4000)).toBe(true);
    expect(rows.map((r) => r.body.slice(r.body.indexOf(":\n\n") + 3)).join("")).toBe(body);
  });

  it("skips an empty context and keeps the context rows", async () => {
    const owner = await h.person("Owner3", "pro"); const study = await h.project(owner.id);
    await putContext(study, owner.id, "   ");
    await db.pool.query(SQL);
    expect(await messages(study)).toHaveLength(0);
    expect((await db.pool.query("select count(*)::int as n from public.project_contexts where study_id = $1", [study])).rows[0].n).toBe(1);
  });
});
