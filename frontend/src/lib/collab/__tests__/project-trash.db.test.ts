/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "./helpers";

// supabase/migrations/20261230090000_project_trash.sql: Trash, restore, permanent delete and purge.
let db: AdminDb;
const h = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db.close(); });

const studyRow = async (id: string) => (await db.pool.query("select * from public.studies where id = $1", [id])).rows[0] as any;
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };

async function setup(plan: "free" | "pro" = "pro") {
  const owner = await h.person("Owner", plan);
  const study = await h.project(owner.id, "Cataract outcomes");
  const reviewer = await h.person("Reviewer");
  await h.join(owner.id, study, reviewer, "reviewer");
  return { owner, study, reviewer };
}

describe("move to Trash", () => {
  it("closes the project for everyone, withdraws invitations and tells the other people on it", async () => {
    const { owner, study, reviewer } = await setup();
    const pending = await h.person("Pending");
    await h.invite(owner.id, study, pending.email, "reviewer");

    const r = await db.rpc("study_trash", { p_actor: owner.id, p_study: study });
    expect(r.title).toBe("Cataract outcomes");
    const row = await studyRow(study);
    expect(row.deleted_by).toBe(owner.id);
    expect(new Date(row.purge_after).getTime() - new Date(row.deleted_at).getTime()).toBe(30 * 86400_000);

    expect(await db.rpc("study_role", { p_study: study, p_user: owner.id })).toBeNull();
    expect(await db.rpc("study_role", { p_study: study, p_user: reviewer.id })).toBeNull();
    expect((await h.as(owner.id, "select id from public.studies where id = $1", [study])).length).toBe(0);
    expect((await h.as(reviewer.id, "select id from public.studies where id = $1", [study])).length).toBe(0);
    expect((await h.as(owner.id, "select id from public.protocol_versions where study_id = $1", [study])).length).toBe(0);

    const invites = (await db.pool.query("select status from public.project_invitations where study_id = $1 and email = $2", [study, pending.email])).rows;
    expect(invites).toEqual([{ status: "revoked" }]);
    const notes = (await db.pool.query("select kind, study_id, title from public.notifications where user_id = $1 and kind = 'project_deleted'", [reviewer.id])).rows;
    expect(notes).toEqual([{ kind: "project_deleted", study_id: null, title: "The project Cataract outcomes was deleted" }]);
    expect(await db.rpc("collab_shared_with", { p_actor: reviewer.id })).toEqual([]);

    const trash = await db.rpc("study_trash_list", { p_actor: owner.id });
    expect(trash.map((t: any) => t.id)).toEqual([study]);
    expect(await db.rpc("study_trash_list", { p_actor: reviewer.id })).toEqual([]);
  });

  it("only the owner can do it, and only once", async () => {
    const { owner, study, reviewer } = await setup();
    await db.rpcFails("study_trash", { p_actor: reviewer.id, p_study: study }, "not_project_owner");
    await db.rpc("study_trash", { p_actor: owner.id, p_study: study });
    await db.rpcFails("study_trash", { p_actor: owner.id, p_study: study }, "not_found");
  });

  it("the browser cannot put a project in Trash or take one out itself", async () => {
    const { owner, study } = await setup();
    expect(await fails(h.asWrite(owner.id, "update public.studies set deleted_at = now(), purge_after = now() where id = $1", [study]))).toMatch(/row-level security/);
    await db.rpc("study_trash", { p_actor: owner.id, p_study: study });
    expect((await h.asWrite(owner.id, "update public.studies set deleted_at = null, purge_after = null where id = $1 returning id", [study])).length).toBe(0);
    expect((await h.asWrite(owner.id, "delete from public.studies where id = $1 returning id", [study])).length).toBe(0);
    expect((await studyRow(study)).deleted_at).not.toBeNull();
  });
});

describe("project limits and restore", () => {
  it("a project in Trash frees its place; restoring is refused at the limit and allowed below it", async () => {
    const owner = await h.person("Free");
    const a = await h.project(owner.id, "A"); await h.project(owner.id, "B"); await h.project(owner.id, "C");
    expect(await fails(h.project(owner.id, "D"))).toMatch(/plan_project_limit/);
    await db.rpc("study_trash", { p_actor: owner.id, p_study: a });
    const d = await h.project(owner.id, "D");
    await db.rpcFails("study_restore", { p_actor: owner.id, p_study: a }, "plan_project_limit");
    await db.rpc("study_trash", { p_actor: owner.id, p_study: d });
    expect((await db.rpc("study_restore", { p_actor: owner.id, p_study: a })).title).toBe("A");
    const row = await studyRow(a);
    expect([row.deleted_at, row.deleted_by, row.purge_after]).toEqual([null, null, null]);
    expect(await db.rpc("study_role", { p_study: a, p_user: owner.id })).toBe("owner");
    expect((await h.as(owner.id, "select id from public.studies where id = $1", [a])).length).toBe(1);
  });

  it("only the owner restores, and not once the 30 days are over", async () => {
    const { owner, study, reviewer } = await setup();
    await db.rpc("study_trash", { p_actor: owner.id, p_study: study });
    await db.rpcFails("study_restore", { p_actor: reviewer.id, p_study: study }, "not_project_owner");
    await db.pool.query("update public.studies set purge_after = now() - interval '1 minute' where id = $1", [study]);
    await db.rpcFails("study_restore", { p_actor: owner.id, p_study: study }, "not_found");
    expect(await db.rpc("study_trash_list", { p_actor: owner.id })).toEqual([]);
    expect(await db.rpc("study_purge_due", { p_limit: 200 })).toContain(study);
  });
});

describe("delete permanently and purge", () => {
  it("needs the owner and the exact title, from a live project or from Trash", async () => {
    const { owner, study, reviewer } = await setup();
    await db.rpcFails("study_delete_now", { p_actor: reviewer.id, p_study: study, p_confirm_title: "Cataract outcomes" }, "not_project_owner");
    await db.rpcFails("study_delete_now", { p_actor: owner.id, p_study: study, p_confirm_title: "cataract outcomes" }, "title_mismatch");
    await db.rpc("study_delete_now", { p_actor: owner.id, p_study: study, p_confirm_title: "  Cataract outcomes " });
    const row = await studyRow(study);
    expect(new Date(row.purge_after).getTime()).toBeLessThanOrEqual(Date.now());
    expect(await db.rpc("study_role", { p_study: study, p_user: owner.id })).toBeNull();
    expect((await db.pool.query("select count(*)::int as n from public.notifications where user_id = $1 and kind = 'project_deleted'", [reviewer.id])).rows[0].n).toBe(1);

    const other = await setup();
    await db.rpc("study_trash", { p_actor: other.owner.id, p_study: other.study });
    await db.rpc("study_delete_now", { p_actor: other.owner.id, p_study: other.study, p_confirm_title: "Cataract outcomes" });
    expect(new Date((await studyRow(other.study)).purge_after).getTime()).toBeLessThanOrEqual(Date.now());
    expect(await db.rpc("study_trash_list", { p_actor: other.owner.id })).toEqual([]);
  });

  it("lists the project's own files, then deletes every record, dataset history included", async () => {
    const { owner, study } = await setup();
    const elsewhere = await h.project(owner.id, "Keep me");
    const ds = (await db.pool.query("insert into public.ds_datasets (study_id, name, created_by, source_format) values ($1, 'Data', $2, 'csv') returning id", [study, owner.id])).rows[0].id;
    const sum = "a".repeat(64);
    const v1 = (await db.pool.query(`insert into public.ds_versions (dataset_id, study_id, version_no, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version)
      values ($1, $2, 1, 'p1', $3, 1, 1, 1, '[]', 't') returning id`, [ds, study, sum])).rows[0].id;
    await db.pool.query(`insert into public.ds_versions (dataset_id, study_id, version_no, parent_version_id, storage_path, checksum, n_rows, n_cols, bytes, variables, engine_version)
      values ($1, $2, 2, $3, 'p2', $4, 1, 1, 1, '[]', 't')`, [ds, study, v1, sum]);
    const man = (await db.pool.query("insert into public.manuscripts (study_id, title) values ($1, 'Paper') returning id", [study])).rows[0].id;
    const objects: [string, string][] = [
      ["protocol-outputs", `${study}/v1/dictionary.xlsx`], ["protocol-outputs", `${study}/deviation-report/1.docx`],
      ["ds-data", `${study}/${ds}/x.json.gz`], ["ds-uploads", `${study}/${owner.id}/raw.csv`],
      ["manuscript-figures", `${owner.id}/${man}/fig.png`],
      ["protocol-outputs", `${elsewhere}/v1/dictionary.xlsx`], ["research-pdfs", `${owner.id}/paper.pdf`],
    ];
    for (const [b, n] of objects) await db.pool.query("insert into storage.objects (bucket_id, name) values ($1, $2)", [b, n]);

    // Nothing is listed or purged while the project is live or still in Trash.
    expect(await db.rpc("study_purge_files", { p_study: study })).toEqual([]);
    expect(await db.rpc("study_purge", { p_study: study })).toBe(false);
    await db.rpc("study_trash", { p_actor: owner.id, p_study: study });
    expect(await db.rpc("study_purge_files", { p_study: study })).toEqual([]);
    expect(await db.rpc("study_purge", { p_study: study })).toBe(false);

    await db.rpc("study_delete_now", { p_actor: owner.id, p_study: study, p_confirm_title: "Cataract outcomes" });
    const files = (await db.rpc("study_purge_files", { p_study: study })) as { bucket: string; name: string }[];
    expect(files.map((f) => `${f.bucket}:${f.name}`).sort()).toEqual(objects.slice(0, 5).map(([b, n]) => `${b}:${n}`).sort());

    expect(await db.rpc("study_purge", { p_study: study })).toBe(true);
    expect(await studyRow(study)).toBeUndefined();
    expect((await db.pool.query("select count(*)::int as n from public.ds_versions where study_id = $1", [study])).rows[0].n).toBe(0);
    expect((await db.pool.query("select count(*)::int as n from public.manuscripts where id = $1", [man])).rows[0].n).toBe(0);
    expect(await studyRow(elsewhere)).toBeDefined();
    expect(await db.rpc("study_purge", { p_study: study })).toBe(false);
  });

  it("the functions are for the server only", async () => {
    const { owner, study } = await setup();
    expect(await fails(h.as(owner.id, "select public.study_trash($1, $2)", [owner.id, study]))).toMatch(/permission denied/);
    expect(await fails(h.as(owner.id, "select public.study_purge($1)", [study]))).toMatch(/permission denied/);
  });
});
