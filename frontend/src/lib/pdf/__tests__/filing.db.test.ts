import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270111090000_library_project_filing.sql: a library paper filed under several projects, each with its own reference and sharing.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db?.close(); });

const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

async function setup() {
  const owner = await h.person("Owner", "pro");
  const a = await h.project(owner.id, "Study A"); const b = await h.project(owner.id, "Study B");
  const teamA = await h.person("TeamA"); await h.join(owner.id, a, teamA, "viewer");
  const teamB = await h.person("TeamB"); await h.join(owner.id, b, teamB, "editor");
  const otherOwner = await h.person("OtherOwner"); const theirs = await h.project(otherOwner.id, "Their study");
  const doc = randomUUID();
  await db.pool.query(
    "insert into public.pdf_documents (id, owner_id, title, original_filename, storage_path, file_size, status) values ($1, $2, 'A paper', 'a.pdf', $3, 1000, 'ready')",
    [doc, owner.id, `${owner.id}/${doc}.pdf`]);
  await db.pool.query("insert into public.pdf_chunks (document_id, page, idx, text) values ($1, 1, 0, 'Some findings.')", [doc]);
  const ref = async (study: string) => (await db.pool.query("insert into public.study_references (study_id, identifier_type, title) values ($1, 'manual', 'A paper') returning id", [study])).rows[0].id as string;
  const file = (study: string) => h.asWrite(owner.id, "insert into public.pdf_document_projects (document_id, study_id) values ($1, $2) returning study_id", [doc, study]);
  const share = (study: string, on: boolean) => h.asWrite(owner.id, "update public.pdf_document_projects set shared_with_project = $3 where document_id = $1 and study_id = $2 returning study_id", [doc, study, on]);
  const sees = async (user: string) => ({
    doc: (await h.as(user, "select id from public.pdf_documents where id = $1", [doc])).length,
    chunks: (await h.as(user, "select id from public.pdf_chunks where document_id = $1", [doc])).length,
  });
  return { owner, a, b, teamA, teamB, otherOwner, theirs, doc, ref, file, share, sees };
}

describe("filing library papers under projects", () => {
  it("files one stored paper under two projects, counted once", async () => {
    const { owner, a, b, doc, file } = await setup();
    await file(a); await file(b);
    const rows = await h.as(owner.id, "select study_id from public.pdf_document_projects where document_id = $1 order by study_id", [doc]);
    expect(rows.map((r) => r.study_id).sort()).toEqual([a, b].sort());
    expect((await db.pool.query("select count(*)::int as n from public.pdf_documents where id = $1", [doc])).rows[0].n).toBe(1);
  });

  it("shares per project: one team can read it without the other", async () => {
    const { a, b, teamA, teamB, file, share, sees } = await setup();
    await file(a); await file(b);
    expect(await sees(teamA.id)).toEqual({ doc: 0, chunks: 0 });
    await share(a, true);
    expect(await sees(teamA.id)).toEqual({ doc: 1, chunks: 1 });
    expect(await sees(teamB.id)).toEqual({ doc: 0, chunks: 0 });
    // Team A sees the shared filing only, not that the paper is also in project B.
    expect((await h.as(teamA.id, "select study_id from public.pdf_document_projects")).map((r) => r.study_id)).toEqual([a]);
    await share(a, false);
    expect(await sees(teamA.id)).toEqual({ doc: 0, chunks: 0 });
  });

  it("lets only the owner file, under their own projects, with a reference from that project", async () => {
    const { owner, a, b, teamB, theirs, doc, ref, file } = await setup();
    expect(await fails(h.asWrite(owner.id, "insert into public.pdf_document_projects (document_id, study_id) values ($1, $2)", [doc, theirs]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(teamB.id, "insert into public.pdf_document_projects (document_id, study_id) values ($1, $2)", [doc, b]))).toMatch(/row-level security/);
    await file(a);
    const refB = await ref(b);
    expect(await fails(h.asWrite(owner.id, "update public.pdf_document_projects set reference_id = $3 where document_id = $1 and study_id = $2", [doc, a, refB]))).toMatch(/pdf_filing_reference_mismatch/);
    const refA = await ref(a);
    await h.asWrite(owner.id, "update public.pdf_document_projects set reference_id = $3 where document_id = $1 and study_id = $2", [doc, a, refA]);
    expect((await db.pool.query("select reference_id from public.pdf_document_projects where document_id = $1", [doc])).rows[0].reference_id).toBe(refA);
    expect(await h.asWrite(teamB.id, "delete from public.pdf_document_projects where document_id = $1 returning study_id", [doc])).toHaveLength(0);
  });

  it("files a paper when its old single link is set, keeps a sharing choice, and unshares a filing the link leaves", async () => {
    const { owner, a, b, doc, ref, share } = await setup();
    const refA = await ref(a);
    await h.asWrite(owner.id, "update public.pdf_documents set study_id = $2, reference_id = $3 where id = $1", [doc, a, refA]);
    expect(await h.as(owner.id, "select study_id, reference_id, shared_with_project from public.pdf_document_projects where document_id = $1", [doc]))
      .toEqual([{ study_id: a, reference_id: refA, shared_with_project: false }]);
    await share(a, true);
    // An unrelated change to the old link keeps the filing's own sharing choice.
    await h.asWrite(owner.id, "update public.pdf_documents set reference_id = null where id = $1", [doc]);
    expect((await db.pool.query("select reference_id, shared_with_project from public.pdf_document_projects where document_id = $1", [doc])).rows[0])
      .toEqual({ reference_id: refA, shared_with_project: true });
    // Moving the old link to project B files it there too, and project A stops being shared.
    await h.asWrite(owner.id, "update public.pdf_documents set study_id = $2 where id = $1", [doc, b]);
    const rows = (await db.pool.query("select study_id, shared_with_project from public.pdf_document_projects where document_id = $1 order by added_at", [doc])).rows;
    expect(rows).toEqual(expect.arrayContaining([{ study_id: a, shared_with_project: false }, { study_id: b, shared_with_project: false }]));
  });

  it("removes filings with the paper or the project", async () => {
    const { owner, a, b, doc, file } = await setup();
    await file(a); await file(b);
    await db.pool.query("delete from public.studies where id = $1", [b]);
    expect((await db.pool.query("select study_id from public.pdf_document_projects where document_id = $1", [doc])).rows).toEqual([{ study_id: a }]);
    await h.asWrite(owner.id, "delete from public.pdf_documents where id = $1", [doc]);
    expect((await db.pool.query("select count(*)::int as n from public.pdf_document_projects where document_id = $1", [doc])).rows[0].n).toBe(0);
  });

  it("copies old links and runs again safely", async () => {
    const { owner, a, doc } = await setup();
    // A link made before the table existed: filing row removed by hand, then the migration runs again and copies it.
    await h.asWrite(owner.id, "update public.pdf_documents set study_id = $2 where id = $1", [doc, a]);
    await db.pool.query("delete from public.pdf_document_projects where document_id = $1", [doc]);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270111090000_library_project_filing.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    expect((await db.pool.query("select study_id from public.pdf_document_projects where document_id = $1", [doc])).rows).toEqual([{ study_id: a }]);
  });
});
