import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261231090000_review_collections.sql: a review set of several collections.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

const MIGRATION = path.resolve(__dirname, "../../../../../supabase/migrations/20261231090000_review_collections.sql");
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id);
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const reviewer = await h.person("Reviewer"); await h.join(owner.id, study, reviewer, "reviewer");
  const stranger = await h.person("Stranger");
  const coll = async (name: string, s = study) => (await db.pool.query("insert into public.reference_collections (study_id, name) values ($1, $2) returning id", [s, name])).rows[0].id as string;
  const flagged = async (s = study) => (await db.pool.query("select name from public.reference_collections where study_id = $1 and in_review order by name", [s])).rows.map((r) => r.name as string);
  return { owner, study, editor, reviewer, stranger, coll, flagged };
}
const set = "select public.set_review_collections($1, $2::uuid[])";

describe("reference_collections.in_review", () => {
  it("is off for a new collection, and members read it", async () => {
    const { study, reviewer, coll } = await setup();
    await coll("Search 1");
    expect(await h.as(reviewer.id, "select in_review from public.reference_collections where study_id = $1", [study])).toEqual([{ in_review: false }]);
  });

  it("carries over the single collection that study_review_settings named", async () => {
    const { owner, study, coll, flagged } = await setup();
    const c = await coll("Search 1"); await coll("Background");
    await db.pool.query("insert into public.study_review_settings (study_id, collection_id, updated_by) values ($1, $2, $3)", [study, c, owner.id]);
    const copy = readFileSync(MIGRATION, "utf8").match(/update public\.reference_collections c set in_review = true[\s\S]*?;/)?.[0];
    expect(copy).toBeTruthy();
    await db.pool.query(copy!);
    expect(await flagged()).toEqual(["Search 1"]);
  });
});

describe("set_review_collections", () => {
  it("sets exactly the given collections, and an empty list means all references", async () => {
    const { owner, editor, study, coll, flagged } = await setup();
    const a = await coll("Search 1"), b = await coll("Search 2"); await coll("Background");
    await h.asWrite(owner.id, set, [study, [a, b]]);
    expect(await flagged()).toEqual(["Search 1", "Search 2"]);
    await h.asWrite(editor.id, set, [study, [b]]);
    expect(await flagged()).toEqual(["Search 2"]);
    await h.asWrite(editor.id, set, [study, []]);
    expect(await flagged()).toEqual([]);
  });

  it("refuses reviewers, strangers and anonymous callers", async () => {
    const { reviewer, stranger, study, coll, flagged } = await setup();
    const a = await coll("Search 1");
    expect(await fails(h.asWrite(reviewer.id, set, [study, [a]]))).toMatch(/not_allowed/);
    expect(await fails(h.asWrite(stranger.id, set, [study, [a]]))).toMatch(/not_allowed/);
    expect(await fails(db.asRole("anon", null, set, [study, [a]]))).toMatch(/permission denied/);
    expect(await flagged()).toEqual([]);
  });

  it("refuses a collection of another project and changes nothing", async () => {
    const { owner, study, coll, flagged } = await setup();
    const a = await coll("Search 1");
    const other = await h.project(owner.id, "Other");
    const foreign = await coll("X", other);
    expect(await fails(h.asWrite(owner.id, set, [study, [a, foreign]]))).toMatch(/collection_not_in_project/);
    expect(await flagged()).toEqual([]);
    expect(await flagged(other)).toEqual([]);
  });

  it("drops a deleted collection from the review set with it", async () => {
    const { owner, study, coll, flagged } = await setup();
    const a = await coll("Search 1"), b = await coll("Search 2");
    await h.asWrite(owner.id, set, [study, [a, b]]);
    await h.asWrite(owner.id, "delete from public.reference_collections where id = $1", [a]);
    expect(await flagged()).toEqual(["Search 2"]);
  });
});
