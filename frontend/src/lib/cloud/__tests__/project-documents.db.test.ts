import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => {
  db = await AdminDb.create();
  // Supabase grants these on storage.objects; the scratch database does not.
  await db.pool.query("grant select, insert, update, delete on storage.objects to authenticated, service_role");
}, 180_000);
afterAll(async () => { await db.close(); });
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const PDF = "application/pdf";

async function register(actor: string, study: string, name = "letter.pdf", size = 1000, mime = PDF) {
  const r = await db.pool.query("select public.project_doc_register($1, $2, $3, $4, $5) as d", [actor, study, name, mime, size]);
  return r.rows[0].d as { id: string; path: string };
}
async function stored(p: string, size: number) {
  await db.pool.query("insert into storage.objects (bucket_id, name, metadata) values ('project-documents', $1, jsonb_build_object('size', $2::bigint))", [p, size]);
}

describe("project documents", () => {
  it("are added by editors, finalized from the stored file, and read by everyone on the project", async () => {
    const owner = await h.person("DocOwner", "pro");
    const viewer = await h.person("DocViewer");
    const stranger = await h.person("DocStranger");
    const study = await h.project(owner.id);
    await h.join(owner.id, study, viewer, "viewer");
    expect(await fails(register(viewer.id, study))).toMatch(/not_allowed/);
    expect(await fails(register(owner.id, study, "run.exe", 10, "application/x-msdownload"))).toMatch(/unsupported_type/);
    expect(await fails(register(owner.id, study, "big.pdf", 30 * 1048576))).toMatch(/invalid_document/);
    const d = await register(owner.id, study);
    expect(d.path.startsWith(`${study}/${d.id}/`)).toBe(true);
    // Before it is finalized nobody sees it; the upload policy accepts only the pending path made by this person.
    expect(await h.as(viewer.id, "select id from project_documents where id = $1", [d.id])).toEqual([]);
    expect(await fails(db.pool.query("select public.project_doc_finalize($1, $2)", [owner.id, d.id]))).toMatch(/upload_missing/);
    await stored(d.path, 1234);
    await db.pool.query("select public.project_doc_finalize($1, $2)", [owner.id, d.id]);
    expect(await h.as(viewer.id, "select size_bytes::int as size from project_documents where id = $1", [d.id])).toEqual([{ size: 1234 }]);
    expect(await h.as(stranger.id, "select id from project_documents where id = $1", [d.id])).toEqual([]);
    expect(await fails(h.as(viewer.id, "select storage_path from project_documents"))).toMatch(/permission denied/);
    expect(await h.as(viewer.id, "select public.project_doc_storage_can_read($1) as ok", [d.path])).toEqual([{ ok: true }]);
    expect(await h.as(stranger.id, "select public.project_doc_storage_can_read($1) as ok", [d.path])).toEqual([{ ok: false }]);
    expect(await fails(h.as(owner.id, "select public.project_doc_register($1, $2, 'x.pdf', 'application/pdf', 10)", [owner.id, study]))).toMatch(/permission denied/);
  });

  it("count against the account's storage, with Data Studio", async () => {
    const owner = await h.person("DocFull");
    const study = await h.project(owner.id);
    await db.pool.query("update public.ds_plan_limits set max_account_storage_bytes = 5000 where plan_key = 'free'");
    try {
      const a = await register(owner.id, study, "a.pdf", 4000);
      await stored(a.path, 4000);
      await db.pool.query("select public.project_doc_finalize($1, $2)", [owner.id, a.id]);
      expect(await fails(register(owner.id, study, "b.pdf", 2000))).toMatch(/storage_full/);
    } finally {
      await db.pool.query("update public.ds_plan_limits set max_account_storage_bytes = 262144000 where plan_key = 'free'");
    }
  });

  it("are deleted by their uploader or the owner only", async () => {
    const owner = await h.person("DocDelOwner", "pro");
    const editor = await h.person("DocDelEditor");
    const other = await h.person("DocDelOther");
    const study = await h.project(owner.id);
    await h.join(owner.id, study, editor, "editor");
    await h.join(owner.id, study, other, "editor");
    const d = await register(editor.id, study);
    await stored(d.path, 10);
    await db.pool.query("select public.project_doc_finalize($1, $2)", [editor.id, d.id]);
    expect(await fails(db.pool.query("select public.project_doc_delete($1, $2)", [other.id, d.id]))).toMatch(/not_allowed/);
    const r = await db.pool.query("select public.project_doc_delete($1, $2) as p", [owner.id, d.id]);
    expect(r.rows[0].p).toBe(d.path);
    expect(await h.as(editor.id, "select id from project_documents where id = $1", [d.id])).toEqual([]);
  });

  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270201090000_project_documents.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
