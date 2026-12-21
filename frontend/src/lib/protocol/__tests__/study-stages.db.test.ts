import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";
import { designFamily } from "../design-details";
import { DESIGN_PATHWAY, designPathway } from "../pathways";
import { STUDY_DESIGN_OPTIONS } from "../options";

// 20270106090000_study_stages.sql: stage, pathway, stage_settings and design_family on studies; the SQL copies of designFamily() and
// designPathway(); the one-time stage backfill rule; and set_study_stage.
let db: AdminDb;
const { person, project, join, as, asWrite } = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const TYPED = [
  "", "   ", "A narrative review of trachoma control", "Umbrella review", "Retrospective chart review of ROP screening",
  "Hospital-based cross-sectional survey", "Single case study of a rare uveitis", "Something new", "RCT of eye drops", "Registry-based study",
  "Clinical audit of cataract outcomes", "Cost-utility analysis", "Mixed method evaluation", "Focus group study", "Prevalence study",
];

describe("SQL copies of the design rules", () => {
  const designs = [...new Set([...STUDY_DESIGN_OPTIONS.flatMap((g) => g.options), ...Object.keys(DESIGN_PATHWAY), ...TYPED])];

  it("gives the same design family as designFamily() for every listed and typed design", async () => {
    const { rows } = await db.pool.query("select d, public.design_family_of(d) as f from unnest($1::text[]) d", [designs]);
    for (const r of rows) expect([r.d, r.f]).toEqual([r.d, designFamily(r.d)]);
  });

  it("gives the same pathway as designPathway() for every listed and typed design", async () => {
    const { rows } = await db.pool.query("select d, public.design_pathway_of(d) as p from unnest($1::text[]) d", [designs]);
    for (const r of rows) expect([r.d, r.p]).toEqual([r.d, designPathway(r.d)]);
  });
});

const setDesign = (study: string, design: string) =>
  db.pool.query("update public.protocol_versions set study_design = $2 where study_id = $1 and status = 'draft'", [study, design]);
const studyRow = async (study: string) =>
  (await db.pool.query("select stage, pathway, stage_settings, design_family from public.studies where id = $1", [study])).rows[0];
const stageFromData = async (study: string) =>
  (await db.pool.query("select public.study_stage_from_data($1) as s", [study])).rows[0].s as string;

describe("study stage columns", () => {
  it("starts a new project at Research Project, following its design", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    expect(await studyRow(study)).toEqual({ stage: "project", pathway: null, stage_settings: {}, design_family: null });
  });

  it("keeps design_family in step with the working protocol's design, also when an editor changes it", async () => {
    const owner = await person("Owner", "pro"); const editor = await person("Editor");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    await asWrite(editor.id, "update public.protocol_versions set study_design = 'Prospective cohort study' where study_id = $1 and status = 'draft'", [study]);
    expect((await studyRow(study)).design_family).toBe("cohort");
    await setDesign(study, "Case report");
    expect((await studyRow(study)).design_family).toBe("case_report");
  });

  it("refuses an unknown stage or pathway", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await expect(db.pool.query("update public.studies set stage = 'writing' where id = $1", [study])).rejects.toThrow(/studies_stage_check/);
    await expect(db.pool.query("update public.studies set pathway = 'other' where id = $1", [study])).rejects.toThrow(/studies_pathway_check/);
  });
});

describe("stage backfill rule", () => {
  it("puts a project with nothing yet at the protocol builder", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await setDesign(study, "Analytical cross-sectional study");
    expect(await stageFromData(study)).toBe("protocol");
  });

  it("puts a case report straight at the manuscript builder", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await setDesign(study, "Case report");
    expect(await stageFromData(study)).toBe("manuscript");
  });

  it("moves on for a dataset, a dissertation, then an article", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await setDesign(study, "Prospective cohort study");
    await db.pool.query("insert into public.ds_datasets (study_id, name) values ($1, 'Baseline')", [study]);
    expect(await stageFromData(study)).toBe("execution");
    await db.pool.query("insert into public.manuscripts (study_id, title, template) values ($1, 'Thesis', 'dissertation')", [study]);
    expect(await stageFromData(study)).toBe("dissertation");
    await db.pool.query("insert into public.manuscripts (study_id, title, template) values ($1, 'Paper', 'original_article')", [study]);
    expect(await stageFromData(study)).toBe("manuscript");
  });

  it("ignores a research proposal, which belongs to the protocol builder", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await db.pool.query("insert into public.manuscripts (study_id, title, template) values ($1, 'Proposal', 'research_proposal')", [study]);
    expect(await stageFromData(study)).toBe("protocol");
  });
});

describe("set_study_stage", () => {
  it("lets the owner and an editor move the project, but not a viewer or supervisor", async () => {
    const owner = await person("Owner", "pro"); const editor = await person("Editor"); const viewer = await person("Viewer");
    const sup = await person("Sup", "free", "supervisor");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    await join(owner.id, study, viewer, "viewer");
    await join(owner.id, study, sup, "reviewer");
    expect(await asWrite(owner.id, "select public.set_study_stage($1, 'protocol') as s", [study])).toEqual([{ s: "protocol" }]);
    expect(await asWrite(editor.id, "select public.set_study_stage($1, 'execution') as s", [study])).toEqual([{ s: "execution" }]);
    expect((await studyRow(study)).stage).toBe("execution");
    await expect(as(viewer.id, "select public.set_study_stage($1, 'manuscript')", [study])).rejects.toThrow(/not_allowed/);
    await expect(as(sup.id, "select public.set_study_stage($1, 'manuscript')", [study])).rejects.toThrow(/not_allowed/);
    await expect(as(owner.id, "select public.set_study_stage($1, 'writing')", [study])).rejects.toThrow(/invalid_stage/);
    expect((await studyRow(study)).stage).toBe("execution");
  });

  it("keeps the backfill function away from the browser", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await expect(as(owner.id, "select public.study_stage_from_data($1)", [study])).rejects.toThrow(/permission denied/);
  });
});

describe("running the migration again", () => {
  it("changes nothing, and keeps every project's stage", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await db.pool.query("update public.studies set stage = 'dissertation', stage_settings = '{\"protocol\": false}' where id = $1", [study]);
    // This file and every later one, in order, twice: rerunning only the first would put back its older copy of the design rules.
    const dir = path.resolve(__dirname, "../../../../../supabase/migrations");
    const files = readdirSync(dir).filter((f) => f >= "20270106090000_study_stages.sql").sort();
    for (let i = 0; i < 2; i++) for (const f of files) await db.pool.query(readFileSync(path.join(dir, f), "utf8"));
    expect(await studyRow(study)).toMatchObject({ stage: "dissertation", stage_settings: { protocol: false } });
  });
});

describe("set_study_stage_settings (20270107090000_study_stage_settings.sql)", () => {
  it("lets the owner and an editor switch stages, keeps only known switches, and refuses a viewer", async () => {
    const owner = await person("Owner", "pro"); const editor = await person("Editor"); const viewer = await person("Viewer");
    const study = await project(owner.id);
    await join(owner.id, study, editor, "editor");
    await join(owner.id, study, viewer, "viewer");
    expect(await asWrite(owner.id, "select public.set_study_stage_settings($1, $2::jsonb) as s", [study, '{"protocol": false, "other": true}']))
      .toEqual([{ s: { protocol: false } }]);
    expect(await asWrite(editor.id, "select public.set_study_stage_settings($1, $2::jsonb) as s", [study, '{"recWarning": false, "protocol": "no"}']))
      .toEqual([{ s: { protocol: false, recWarning: false } }]);
    await expect(as(viewer.id, "select public.set_study_stage_settings($1, '{\"protocol\": true}'::jsonb)", [study])).rejects.toThrow(/not_allowed/);
    await expect(as(owner.id, "select public.set_study_stage_settings($1, '[]'::jsonb)", [study])).rejects.toThrow(/invalid_settings/);
    expect((await studyRow(study)).stage_settings).toEqual({ protocol: false, recWarning: false });
  });
});

describe("narrative review family (20270108090000_narrative_review_family.sql)", () => {
  it("files a narrative review under its own family, also for projects saved before the change", async () => {
    const owner = await person("Owner");
    const study = await project(owner.id);
    await setDesign(study, "Narrative review");
    expect((await studyRow(study)).design_family).toBe("narrative_review");
    await db.pool.query("update public.studies set design_family = 'systematic_review' where id = $1", [study]);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270108090000_narrative_review_family.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
    expect((await studyRow(study)).design_family).toBe("narrative_review");
  });
});
