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
const orcidOf = async (id: string) => (await db.pool.query("select orcid_id, orcid_verified_at from profiles where id = $1", [id])).rows[0] as any;

describe("linking an ORCID iD", () => {
  it("cannot be set by the researcher, only by the server after ORCID's sign-in", async () => {
    const p = await h.person("Researcher");
    expect(await fails(h.asWrite(p.id, "update profiles set orcid_id = '0000-0002-1825-0097', orcid_verified_at = now() where id = $1", [p.id]))).toMatch(/signing in to ORCID/);
    await db.pool.query("update profiles set orcid_id = '0000-0002-1825-0097', orcid_verified_at = now() where id = $1", [p.id]);
    expect((await orcidOf(p.id)).orcid_id).toBe("0000-0002-1825-0097");
    // Changing it to another iD is refused too; removing it is allowed.
    expect(await fails(h.asWrite(p.id, "update profiles set orcid_id = '0000-0001-5109-3700' where id = $1", [p.id]))).toMatch(/signing in to ORCID/);
    await h.asWrite(p.id, "update profiles set orcid_id = null, orcid_verified_at = null where id = $1", [p.id]);
    expect((await orcidOf(p.id)).orcid_id).toBeNull();
    // Other profile details still save as before.
    await h.asWrite(p.id, "update profiles set institution = 'Makerere University' where id = $1", [p.id]);
  });
  it("links each iD to one account and checks its form", async () => {
    const a = await h.person("A"), b = await h.person("B");
    await db.pool.query("update profiles set orcid_id = '0000-0001-5109-3700', orcid_verified_at = now() where id = $1", [a.id]);
    expect(await fails(db.pool.query("update profiles set orcid_id = '0000-0001-5109-3700' where id = $1", [b.id]))).toMatch(/profiles_orcid_unique/);
    expect(await fails(db.pool.query("update profiles set orcid_id = 'not-an-id' where id = $1", [b.id]))).toMatch(/profiles_orcid_format/);
  });
  it("can be run twice", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270127090000_orcid_link.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
