/* eslint-disable @typescript-eslint/no-explicit-any -- rows from pg are untyped */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const q = async (sql: string, params: unknown[] = []) => (await db.pool.query(sql, params)).rows as any[];

async function setup() {
  const owner = await h.person("Owner");
  const study = await h.project(owner.id, "Retinopathy");
  const ref = async (title: string) => (await q("insert into study_references (study_id, identifier_type, title) values ($1, 'manual', $2) returning id", [study, title]))[0].id as string;
  const keep = await ref("Kept"), dup = await ref("Duplicate"), other = await ref("Other");
  const content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: dup }] } }] }] };
  const ms = (await q("insert into manuscripts (study_id, title, content) values ($1, 'Chapter', $2) returning id, revision", [study, content]))[0];
  await q("insert into study_evidence (study_id, reference_id, cells) values ($1, $2, '{}')", [study, dup]);
  await q("insert into reference_screening (study_id, reference_id, title_abstract) values ($1, $2, 'include'), ($1, $3, 'exclude')", [study, keep, dup]);
  await q("update protocol_versions set background = jsonb_build_object('refs', jsonb_build_object('problem', jsonb_build_array($2::text))) where study_id = $1", [study, dup]);
  return { owner, study, keep, dup, other, ms };
}
const merge = (user: string, study: string, keep: string, remove: string[], docs: unknown[] = []) =>
  h.asWrite(user, "select public.study_references_merge($1, $2, $3::uuid[], $4::jsonb)", [study, keep, remove, JSON.stringify(docs)]);

describe("merging duplicate references", () => {
  it("moves citations, reading notes and protocol citations to the kept reference before deleting the duplicate", async () => {
    const s = await setup();
    const fixed = { type: "doc", content: [{ type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: s.keep }] } }] }] };
    await merge(s.owner.id, s.study, s.keep, [s.dup], [{ id: s.ms.id, revision: s.ms.revision, content: fixed }]);
    expect((await q("select id from study_references where study_id = $1 order by title", [s.study])).map((r) => r.id).sort()).toEqual([s.keep, s.other].sort());
    const ms = (await q("select content, revision from manuscripts where id = $1", [s.ms.id]))[0];
    expect(ms.content.content[0].content[0].attrs.items[0].id).toBe(s.keep);
    expect(ms.revision).toBe(s.ms.revision + 1);
    expect((await q("select reference_id from study_evidence where study_id = $1", [s.study])).map((r) => r.reference_id)).toEqual([s.keep]);
    // The kept reference already had a screening decision, so it stays and the duplicate's is dropped.
    expect(await q("select reference_id, title_abstract from reference_screening where study_id = $1", [s.study])).toEqual([{ reference_id: s.keep, title_abstract: "include" }]);
    expect((await q("select background from protocol_versions where study_id = $1", [s.study]))[0].background.refs.problem).toEqual([s.keep]);
  });
  it("stops without changing anything when a document was saved meanwhile", async () => {
    const s = await setup();
    expect(await fails(merge(s.owner.id, s.study, s.keep, [s.dup], [{ id: s.ms.id, revision: s.ms.revision + 5, content: { type: "doc", content: [] } }]))).toMatch(/document_changed/);
    expect((await q("select count(*)::int as n from study_references where study_id = $1", [s.study]))[0].n).toBe(3);
  });
  it("is refused to people who cannot edit the project, and for references from another project", async () => {
    const s = await setup();
    const stranger = await h.person("Stranger");
    expect(await fails(merge(stranger.id, s.study, s.keep, [s.dup]))).toMatch(/not_allowed/);
    const t = await setup();
    expect(await fails(merge(s.owner.id, s.study, s.keep, [t.dup]))).toMatch(/not_found/);
    expect(await fails(merge(s.owner.id, s.study, s.keep, [s.keep]))).toMatch(/bad_request/);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270128090000_reference_merge.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
