import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// supabase/migrations/20261222090000_pdf_ai_notes.sql: saved AI answers and comparisons.
let db: AdminDb;
const h = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 180_000);
afterAll(async () => { await db?.close(); });

const fails = async (p: Promise<unknown>) => { try { await p; return ""; } catch (e) { return (e as Error).message; } };
const note = (owner: string, title = "A note") => db.pool.query(
  "insert into public.pdf_ai_notes (owner_id, kind, title, content) values ($1, 'answer', $2, '{\"found\": false, \"points\": []}') returning id", [owner, title]);

describe("saved AI notes", () => {
  it("are private to their owner, who can read and delete them", async () => {
    const owner = await h.person("Owner"); const other = await h.person("Other");
    const id = (await note(owner.id)).rows[0].id as string;
    expect(await h.as(owner.id, "select id from public.pdf_ai_notes where id = $1", [id])).toHaveLength(1);
    expect(await h.as(other.id, "select id from public.pdf_ai_notes where id = $1", [id])).toHaveLength(0);
    expect(await h.asWrite(other.id, "delete from public.pdf_ai_notes where id = $1 returning id", [id])).toHaveLength(0);
    expect(await h.asWrite(owner.id, "delete from public.pdf_ai_notes where id = $1 returning id", [id])).toHaveLength(1);
  });

  it("can only be created and changed by the server", async () => {
    const owner = await h.person("Owner");
    const id = (await note(owner.id)).rows[0].id as string;
    expect(await fails(h.asWrite(owner.id, "insert into public.pdf_ai_notes (owner_id, kind, title, content) values ($1, 'answer', 'Mine', '{}')", [owner.id]))).toMatch(/permission denied/);
    expect(await fails(h.asWrite(owner.id, "update public.pdf_ai_notes set content = '{\"forged\": true}' where id = $1", [id]))).toMatch(/permission denied/);
    expect(await fails(h.asWrite(owner.id, "update public.pdf_ai_notes set title = 'x' where id = $1", [id]))).toMatch(/permission denied/);
  });

  it("checks their shape", async () => {
    const owner = await h.person("Owner");
    expect(await fails(db.pool.query("insert into public.pdf_ai_notes (owner_id, kind, title, content) values ($1, 'essay', 't', '{}')", [owner.id]))).toMatch(/check/);
    expect(await fails(db.pool.query("insert into public.pdf_ai_notes (owner_id, kind, title, content) values ($1, 'answer', '  ', '{}')", [owner.id]))).toMatch(/check/);
    expect(await fails(db.pool.query("insert into public.pdf_ai_notes (owner_id, kind, title, content) values ($1, 'answer', 't', '[]')", [owner.id]))).toMatch(/check/);
  });

  it("stop at 1,000 per user", async () => {
    const owner = await h.person("Busy"); const other = await h.person("Other");
    await db.pool.query("insert into public.pdf_ai_notes (owner_id, kind, title, content) select $1, 'answer', 'n' || g, '{}' from generate_series(1, 999) g", [owner.id]);
    expect(await fails(note(owner.id, "number 1000"))).toBe("");
    expect(await fails(note(owner.id, "one too many"))).toMatch(/pdf_ai_notes_full/);
    expect(await fails(note(other.id))).toBe("");
  });
});
