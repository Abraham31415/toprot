import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270117090000_rec_approval.sql: the REC approval mark locks a draft, can be set on a locked version, ticks the Ethics approved
// milestone, stays the owner's, and leaves the locked protocol's content untouchable.
let db: AdminDb;
const { person, project, join, asWrite } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const draftOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const row = async (v: string) => (await db.pool.query("select status, rec_approved_on::text, rec_reference, rec_letter_path, rec_marked_by from public.protocol_versions where id = $1", [v])).rows[0];
const mark = (user: string, v: string, date: string | null, ref: string | null = null, p: string | null = null) =>
  asWrite(user, "select public.mark_rec_approval($1, $2::date, $3, $4) as r", [v, date, ref, p]);

describe("REC approval mark", () => {
  it("locks a draft, records the mark and ticks the milestone", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const v = await draftOf(study);
    await mark(owner.id, v, "2026-11-05", " SOMREC-1 ", `${study}/${v}/rec-approval-letter-x.pdf`);
    expect(await row(v)).toMatchObject({ status: "registered", rec_approved_on: "2026-11-05", rec_reference: "SOMREC-1", rec_letter_path: `${study}/${v}/rec-approval-letter-x.pdf`, rec_marked_by: owner.id });
    const m = (await db.pool.query("select status, completed_at::date::text as d from public.milestones where study_id = $1 and milestone_type = 'ethics_approved'", [study])).rows[0];
    expect(m).toEqual({ status: "complete", d: "2026-11-05" });
    // The locked content still cannot change, by the owner or anyone else.
    await expect(db.pool.query("update public.protocol_versions set research_question = 'x' where id = $1", [v])).rejects.toThrow(/immutable/);
    await expect(db.pool.query("update public.protocol_versions set rec_reference = 'forged' where id = $1", [v])).rejects.toThrow(/immutable/);
  });

  it("marks an already locked version, and can take the mark off", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    const v = await draftOf(study);
    await db.pool.query("update public.protocol_versions set status = 'registered', registered_at = now() where id = $1", [v]);
    await mark(owner.id, v, "2026-10-01");
    expect((await row(v)).rec_approved_on).toBe("2026-10-01");
    await mark(owner.id, v, null);
    expect(await row(v)).toMatchObject({ status: "registered", rec_approved_on: null, rec_reference: null, rec_marked_by: null });
  });

  it("is the owner's alone, refuses a letter from elsewhere and a future date", async () => {
    const owner = await person("Owner", "pro");
    const editor = await person("Editor");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    const v = await draftOf(study);
    await expect(mark(editor.id, v, "2026-11-05")).rejects.toThrow(/not_owner/);
    await expect(mark(owner.id, v, "2026-11-05", null, `${study}/other/letter.pdf`)).rejects.toThrow(/bad_letter_path/);
    await expect(mark(owner.id, v, "2999-01-01")).rejects.toThrow(/bad_date/);
    expect((await row(v)).status).toBe("draft");
  });

  it("runs again safely", async () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270117090000_rec_approval.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
