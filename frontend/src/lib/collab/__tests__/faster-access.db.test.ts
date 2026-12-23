/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the scratch database are untyped */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers, type Person } from "./helpers";

// 20270227090000_faster_access_rules.sql: the access rules are as strict as before; only how they are worked out changed.
let db: AdminDb;
const { person, project, join, as } = makeHelpers(() => db);
beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

describe("faster access rules", () => {
  it("give every person exactly the projects study_role gives them, for reading and for changing", async () => {
    const owner = await person("Owner", "pro"), editor = await person("Editor"), reviewer = await person("Reviewer"), viewer = await person("Viewer"), outsider = await person("Outsider");
    const lapsed = await person("Lapsed", "pro"), lapsedEditor = await person("LapsedEditor");
    const open = await project(owner.id, "Open"), trashed = await project(owner.id, "Trashed"), other = await project(outsider.id, "Other");
    const dormant = await project(lapsed.id, "Dormant");
    for (const [p, r] of [[editor, "editor"], [reviewer, "reviewer"], [viewer, "viewer"]] as [Person, string][]) { await join(owner.id, open, p, r); await join(owner.id, trashed, p, r); }
    await join(lapsed.id, dormant, lapsedEditor, "editor");
    await db.pool.query("update public.studies set deleted_at = now(), purge_after = now() + interval '30 days' where id = $1", [trashed]);
    await db.pool.query("delete from public.ai_subscriptions where user_id = $1", [lapsed.id]); // the editor's role goes dormant on the Free plan
    const studies = [open, trashed, other, dormant];
    for (const p of [owner, editor, reviewer, viewer, outsider, lapsed, lapsedEditor]) {
      for (const s of studies) {
        const [r] = await as(p.id, `select public.can_read_study($1) as read_old, public.can_write_study($1) as write_old,
          $1 in (select public.my_study_ids(false)) as read_new, $1 in (select public.my_study_ids(true)) as write_new`, [s]);
        expect([r.read_new, r.write_new], `${s} for person ${p.id}`).toEqual([r.read_old, r.write_old]);
      }
    }
    // A sample of what that means: the editor reads and changes only the open project, the viewer only reads it.
    expect((await as(editor.id, "select study_id from public.protocol_versions")).map((x: any) => x.study_id)).toEqual([open]);
    expect((await as(viewer.id, "select study_id from public.protocol_versions")).map((x: any) => x.study_id)).toEqual([open]);
    expect(await as(lapsedEditor.id, "select study_id from public.protocol_versions")).toEqual([]);
    expect(await as(outsider.id, "select id from public.protocol_versions where study_id = $1", [open])).toEqual([]);
  });

  it("leave no rule asking per row for a plain project column", async () => {
    const rows = (await db.pool.query("select policyname, coalesce(qual, '') || ' ' || coalesce(with_check, '') as t from pg_policies where schemaname = 'public'")).rows as { policyname: string; t: string }[];
    const left = rows.filter((r) => /can_(read|write)_study\((public\.)?(study_id|id|[a-z]\.study_id|study_id_for_protocol_version\(\w+\)|manuscript_study\(\w+\))\)/.test(r.t) || /[^(] *auth\.uid\(\)/.test(r.t.replace(/\( SELECT auth\.uid\(\) AS uid\)/g, "")));
    expect(left.map((r) => r.policyname)).toEqual([]);
  });
});
