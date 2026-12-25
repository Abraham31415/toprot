import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270310090000_editors_save_objectives.sql: editors (can_write_study) can save the Objectives and Variables sections, which go
// through replace_protocol_objectives / replace_protocol_variables. Viewers and reviewers still cannot.
let db: AdminDb;
const { person, project, join, as, asWrite } = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const REF = "11111111-1111-4111-8111-111111111111";
const objectives = JSON.stringify([{ objective_type: "primary", description: "Estimate prevalence", ref: REF, research_question: "How common is it?" }]);
const variables = JSON.stringify([{ variable_name: "Sex", variable_slug: "sex", variable_type: "categorical", role: "covariate", value_labels: { 1: "Male", 2: "Female" }, objective_refs: [REF] }]);
const versionOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;

describe("editors save objectives and variables", () => {
  it("lets an editor replace both lists, keeping refs, questions, value labels and links", async () => {
    const owner = await person("Owner", "pro"); const editor = await person("Editor");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    const version = await versionOf(study);
    await asWrite(editor.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [version, objectives]);
    await asWrite(editor.id, "select public.replace_protocol_variables($1, $2::jsonb)", [version, variables]);
    const o = (await db.pool.query("select ref, research_question from public.protocol_objectives where protocol_version_id = $1", [version])).rows;
    expect(o).toEqual([{ ref: REF, research_question: "How common is it?" }]);
    const v = (await db.pool.query("select variable_slug, value_labels, objective_refs from public.protocol_variables where protocol_version_id = $1", [version])).rows;
    expect(v).toEqual([{ variable_slug: "sex", value_labels: { 1: "Male", 2: "Female" }, objective_refs: [REF] }]);
  });

  it("still refuses a viewer and a reviewer", async () => {
    const owner = await person("Owner", "pro"); const viewer = await person("Viewer");
    const sup = await person("Sup", "free", "supervisor");
    const study = await project(owner.id);
    await join(owner.id, study, viewer, "viewer");
    await join(owner.id, study, sup, "reviewer");
    const version = await versionOf(study);
    for (const u of [viewer.id, sup.id]) {
      await expect(as(u, "select public.replace_protocol_objectives($1, $2::jsonb)", [version, objectives])).rejects.toThrow(/owner or an editor|not found/);
      await expect(as(u, "select public.replace_protocol_variables($1, $2::jsonb)", [version, variables])).rejects.toThrow(/owner or an editor|not found/);
    }
  });

  it("lets the owner save as before, and refuses a registered version", async () => {
    const owner = await person("Owner", "pro");
    const study = await project(owner.id);
    const version = await versionOf(study);
    await asWrite(owner.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [version, objectives]);
    await db.pool.query("update public.protocol_versions set status = 'registered' where id = $1", [version]);
    await expect(as(owner.id, "select public.replace_protocol_objectives($1, $2::jsonb)", [version, objectives])).rejects.toThrow(/draft/);
  });
});
