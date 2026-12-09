import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers, type Person } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261219090000_pdf_library_plan_limits.sql: PDF library limits by plan, a team's shared allowance, and the upload policy.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db?.close(); });

const MB = 1048576;
async function addPdf(owner: string, size: number) {
  const id = randomUUID();
  await db.pool.query(
    "insert into public.pdf_documents (id, owner_id, title, original_filename, storage_path, file_size, status) values ($1, $2, 'A paper', 'a.pdf', $3, $4, 'ready')",
    [id, owner, `${owner}/${id}.pdf`, size]);
  return id;
}
const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const usage = async (user: string) => db.rpc("pdf_library_usage", { p_user: user });
async function teamOf(owner: Person, ...paid: Person[]) {
  const team = await db.rpc<string>("team_create", { p_actor: owner.id, p_name: "Lab" });
  await db.pool.query(`insert into public.team_subscriptions (team_id, status, paid_seats, current_period_start, current_period_end)
    values ($1, 'active', 5, now() - interval '1 day', now() + interval '20 days')`, [team]);
  for (const p of paid) await db.pool.query("insert into public.team_memberships (team_id, user_id, role, seat_type) values ($1, $2, 'member', 'paid')", [team, p.id]);
  return team;
}

describe("PDF library plan limits", () => {
  it("gives Free 100 PDFs, 250 MB and 20 MB a file, and Pro and Advanced more", async () => {
    const free = await h.person("Free");
    expect(await usage(free.id)).toMatchObject({ plan: "free", scope: "user", max_documents: 100, max_storage_bytes: 250 * MB, max_file_bytes: 20 * MB, documents: 0, bytes: 0 });
    const pro = await h.person("Pro", "pro");
    expect(await usage(pro.id)).toMatchObject({ plan: "pro", max_documents: 1000, max_storage_bytes: 2048 * MB, max_file_bytes: 50 * MB });
    const adv = await h.person("Adv"); await h.subscribe(adv.id, "advanced");
    expect(await usage(adv.id)).toMatchObject({ plan: "advanced", max_documents: 2000, max_storage_bytes: 5120 * MB });
  });

  it("refuses a file over the plan's size, a PDF past the count, and bytes past the storage", async () => {
    const free = await h.person("Free");
    expect(await fails(addPdf(free.id, 21 * MB))).toMatch(/pdf_file_too_large/);
    const pro = await h.person("Pro", "pro");
    await addPdf(pro.id, 50 * MB);
    expect(await fails(addPdf(pro.id, 50 * MB + 1))).toMatch(/check constraint|pdf_file_too_large/);
    await db.pool.query("update public.pdf_plan_limits set max_documents = 2, max_storage_bytes = $1 where plan_key = 'free'", [30 * MB]);
    try {
      const f2 = await h.person("Free2");
      await addPdf(f2.id, 10 * MB); await addPdf(f2.id, 10 * MB);
      expect(await fails(addPdf(f2.id, MB))).toMatch(/pdf_library_full/);
      const f3 = await h.person("Free3");
      await addPdf(f3.id, 20 * MB);
      expect(await fails(addPdf(f3.id, 11 * MB))).toMatch(/pdf_quota_exceeded/);
      expect(await usage(f3.id)).toMatchObject({ documents: 1, bytes: 20 * MB });
    } finally {
      await db.pool.query("update public.pdf_plan_limits set max_documents = 100, max_storage_bytes = $1 where plan_key = 'free'", [250 * MB]);
    }
  });

  it("shares one Team allowance between the team's paid members, not its guests or other people", async () => {
    const owner = await h.person("Owner"); const a = await h.person("A"); const outsider = await h.person("Out");
    await teamOf(owner, a);
    await addPdf(owner.id, 30 * MB); await addPdf(a.id, 40 * MB); await addPdf(outsider.id, 5 * MB);
    expect(await usage(a.id)).toMatchObject({ plan: "team", scope: "team", max_documents: 5000, max_storage_bytes: 20480 * MB, documents: 2, bytes: 70 * MB, own_documents: 1 });
    expect(await usage(outsider.id)).toMatchObject({ plan: "free", scope: "user", documents: 1 });
    await db.pool.query("update public.pdf_plan_limits set max_documents = 2 where plan_key = 'team'");
    try { expect(await fails(addPdf(owner.id, MB))).toMatch(/pdf_library_full/); }
    finally { await db.pool.query("update public.pdf_plan_limits set max_documents = 5000 where plan_key = 'team'"); }
  });

  it("falls back to the member's own plan when the Team plan ends, and deletes nothing", async () => {
    const owner = await h.person("Owner", "pro");
    const team = await teamOf(owner);
    await addPdf(owner.id, MB);
    expect((await usage(owner.id)).plan).toBe("team");
    await db.pool.query("update public.team_subscriptions set status = 'canceled' where team_id = $1", [team]);
    expect(await usage(owner.id)).toMatchObject({ plan: "pro", scope: "user", documents: 1 });
  });

  it("lets the browser read only its own limits, and blocks uploads once storage is full", async () => {
    const u = await h.person("U");
    await db.pool.query("grant select, insert on storage.objects to authenticated"); // as on Supabase
    expect(await h.as(u.id, "select public.pdf_library_limits() as l")).toMatchObject([{ l: { plan: "free", documents: 0 } }]);
    expect(await fails(h.as(u.id, "select public.pdf_library_usage($1)", [u.id]))).toMatch(/permission denied/);
    const upload = (size: number) => h.as(u.id, "insert into storage.objects (bucket_id, name, metadata) values ('research-pdfs', $1, $2) returning id", [`${u.id}/${randomUUID()}.pdf`, { size }]);
    expect(await upload(20 * MB)).toHaveLength(1);
    expect(await fails(h.as(u.id, "insert into storage.objects (bucket_id, name, metadata) values ('research-pdfs', $1, '{}') returning id", [`${randomUUID()}/${randomUUID()}.pdf`]))).toMatch(/row-level security/);
    await db.pool.query("insert into storage.objects (bucket_id, name, metadata) values ('research-pdfs', $1, $2)", [`${u.id}/${randomUUID()}.pdf`, { size: 250 * MB }]);
    expect(await fails(upload(MB))).toMatch(/row-level security/);
    expect((await db.pool.query("select file_size_limit from storage.buckets where id = 'research-pdfs'")).rows[0].file_size_limit).toBe(String(50 * MB));
  });
});
