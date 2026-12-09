import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261220090000_pdf_library_project_sharing.sql: sharing a PDF with the team of its linked project.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db?.close(); });

const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

async function setup() {
  const owner = await h.person("Owner", "pro"); const study = await h.project(owner.id); const other = await h.project(owner.id, "Other study");
  const editor = await h.person("Editor"); await h.join(owner.id, study, editor, "editor");
  const viewer = await h.person("Viewer"); await h.join(owner.id, study, viewer, "viewer");
  const stranger = await h.person("Stranger");
  const doc = randomUUID();
  await db.pool.query(
    "insert into public.pdf_documents (id, owner_id, title, original_filename, storage_path, file_size, status) values ($1, $2, 'Shared paper', 'a.pdf', $3, 1000, 'ready')",
    [doc, owner.id, `${owner.id}/${doc}.pdf`]);
  await h.asWrite(owner.id, "update public.pdf_documents set study_id = $2 where id = $1", [doc, study]); // links are checked as the owner
  await db.pool.query("insert into public.pdf_chunks (document_id, page, idx, text) values ($1, 1, 0, 'Retinopathy of prematurity was found in eighteen percent of infants.')", [doc]);
  await db.pool.query("insert into public.pdf_annotations (document_id, owner_id, page, quote, note) values ($1, $2, 1, 'eighteen percent', 'Main result')", [doc, owner.id]);
  const share = (on: boolean) => h.asWrite(owner.id, "update public.pdf_documents set shared_with_project = $2 where id = $1 returning id", [doc, on]);
  const sees = async (user: string) => ({
    doc: (await h.as(user, "select id from public.pdf_documents where id = $1", [doc])).length,
    chunks: (await h.as(user, "select id from public.pdf_chunks where document_id = $1", [doc])).length,
    notes: (await h.as(user, "select id from public.pdf_annotations where document_id = $1", [doc])).length,
  });
  return { owner, study, other, editor, viewer, stranger, doc, share, sees };
}

describe("sharing a PDF with its project team", () => {
  it("is private until the owner shares it, then readable by everyone on the project and nobody else", async () => {
    const { editor, viewer, stranger, share, sees } = await setup();
    expect(await sees(viewer.id)).toEqual({ doc: 0, chunks: 0, notes: 0 });
    expect(await share(true)).toHaveLength(1);
    expect(await sees(viewer.id)).toEqual({ doc: 1, chunks: 1, notes: 1 });
    expect(await sees(editor.id)).toEqual({ doc: 1, chunks: 1, notes: 1 });
    expect(await sees(stranger.id)).toEqual({ doc: 0, chunks: 0, notes: 0 });
    await share(false);
    expect(await sees(editor.id)).toEqual({ doc: 0, chunks: 0, notes: 0 });
  });

  it("lets only the owner share, edit, delete or annotate it", async () => {
    const { editor, doc, share } = await setup();
    await share(true);
    expect(await h.asWrite(editor.id, "update public.pdf_documents set shared_with_project = false, title = 'Mine now' where id = $1 returning id", [doc])).toHaveLength(0);
    expect(await h.asWrite(editor.id, "delete from public.pdf_documents where id = $1 returning id", [doc])).toHaveLength(0);
    expect(await fails(h.asWrite(editor.id, "insert into public.pdf_annotations (document_id, page, note) values ($1, 1, 'x')", [doc]))).toMatch(/row-level security/);
    expect(await fails(h.asWrite(editor.id, "update public.pdf_annotations set note = 'changed' where document_id = $1", [doc]))).toBe("");
    expect((await db.pool.query("select note from public.pdf_annotations where document_id = $1", [doc])).rows[0].note).toBe("Main result");
    expect((await db.pool.query("select title, shared_with_project from public.pdf_documents where id = $1", [doc])).rows[0]).toEqual({ title: "Shared paper", shared_with_project: true });
  });

  it("switches sharing off when the PDF moves to another project or is unlinked, and refuses sharing with no project", async () => {
    const { owner, other, doc, share, editor } = await setup();
    await share(true);
    await h.asWrite(owner.id, "update public.pdf_documents set study_id = $2 where id = $1", [doc, other]);
    expect((await db.pool.query("select shared_with_project from public.pdf_documents where id = $1", [doc])).rows[0].shared_with_project).toBe(false);
    await h.asWrite(owner.id, "update public.pdf_documents set shared_with_project = true where id = $1", [doc]);
    await h.asWrite(owner.id, "update public.pdf_documents set study_id = null where id = $1", [doc]);
    expect((await db.pool.query("select shared_with_project from public.pdf_documents where id = $1", [doc])).rows[0].shared_with_project).toBe(false);
    expect(await h.asWrite(owner.id, "update public.pdf_documents set shared_with_project = true where id = $1 returning shared_with_project", [doc])).toEqual([{ shared_with_project: false }]);
    expect((await h.as(editor.id, "select id from public.pdf_documents where id = $1", [doc])).length).toBe(0);
  });

  it("keeps a member's own library search to their own PDFs, and finds a shared PDF when it is named", async () => {
    const { editor, doc, share } = await setup();
    await share(true);
    expect(await h.as(editor.id, "select document_id from public.search_pdf_chunks('retinopathy')")).toHaveLength(0);
    expect(await h.as(editor.id, "select document_id from public.search_pdf_chunks('retinopathy', $1)", [[doc]])).toEqual([{ document_id: doc }]);
    expect(await h.as(editor.id, "select public.can_read_pdf($1) as ok", [doc])).toEqual([{ ok: true }]);
  });
});
