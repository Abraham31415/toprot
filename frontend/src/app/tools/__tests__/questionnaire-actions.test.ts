import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const state: {
  write: boolean; read: boolean;
  rpcs: { fn: string; args: Row }[];
  tables: Record<string, Row[]>;
  single: Record<string, Row | null>;
  applied: Row[];
} = { write: true, read: true, rpcs: [], tables: {}, single: {}, applied: [] };

const client = {
  rpc: async (fn: string, args: Row) => { state.rpcs.push({ fn, args }); return { data: { questionnaire_id: "11111111-1111-4111-8111-111111111111", version_number: 4 }, error: null }; },
  from: (table: string) => ({
    select: () => {
      const chain: Record<string, unknown> = {};
      for (const m of ["eq", "order", "limit", "in"]) chain[m] = () => chain;
      chain.maybeSingle = async () => ({ data: state.single[table] ?? null, error: null });
      chain.then = (res: (v: unknown) => unknown) => res({ data: state.tables[table] ?? [], error: null });
      return chain;
    },
  }),
};
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/collab/access", () => ({
  requireProject: async (_s: string, cap: string) => {
    if (cap === "write" ? !state.write : !state.read) return { ok: false, error: "You have read-only access to this project.", status: 403 };
    return { ok: true, supabase: client, userId: "u1", role: "owner", canWrite: state.write, isOwner: true };
  },
}));
vi.mock("../actions", () => ({ applyToolAction: async (...args: unknown[]) => { state.applied.push({ args }); return { message: "Added 2 variables." }; } }));

import { listProjectQuestionnaires, openProjectQuestionnaire, saveProjectQuestionnaire } from "../questionnaire-actions";

const STUDY = "22222222-2222-4222-8222-222222222222";
const Q = "11111111-1111-4111-8111-111111111111";
const rows = JSON.stringify([
  { id: "smoke", section: "", text: "Do you smoke", type: "yesno", options: "", required: "yes", unit: "" },
  { id: "packs", section: "", text: "Packs a day", type: "integer", options: "", required: "yes", unit: "packs", showIfId: "smoke", showIfValue: "Yes" },
  { id: "blank", section: "", text: "", type: "text", options: "", required: "yes", unit: "" },
]);

beforeEach(() => {
  state.write = true; state.read = true; state.rpcs = []; state.applied = [];
  state.tables = { protocol_variables: [{ variable_slug: "q1_do_you_smoke" }], protocol_versions: [{ id: "pv1", version_number: 1, status: "draft" }] };
  state.single = { protocol_versions: { id: "pv1" } };
});

describe("saveProjectQuestionnaire", () => {
  it("saves a new version with the definition, linked protocol version and variable names, and adds missing variables", async () => {
    const r = await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: Q, title: " Baseline ", lang2: "Luganda (lg)", rows, note: "first", addVariables: true });
    expect(r.error).toBeUndefined();
    expect(state.rpcs[0].fn).toBe("save_study_questionnaire");
    const a = state.rpcs[0].args;
    expect(a).toMatchObject({ p_study: STUDY, p_questionnaire: Q, p_title: "Baseline", p_question_count: 2, p_protocol_version: "pv1", p_variable_slugs: ["q1_do_you_smoke", "q2_packs_a_day"], p_note: "first" });
    const def = a.p_definition as { v: number; title: string; language: string; rows: Row[] };
    expect(def).toMatchObject({ v: 1, title: "Baseline", language: "Luganda (lg)" });
    expect(def.rows).toHaveLength(2);
    expect(def.rows[1]).toEqual({ id: "packs", text: "Packs a day", type: "integer", required: "yes", unit: "packs", showIfId: "smoke", showIfValue: "Yes" });
    expect(state.applied).toHaveLength(1);
    expect(r.message).toBe('Saved as version 4 of "Baseline". Added 2 variables. 1 of 2 questionnaire variables are in the protocol.');
  });
  it("ties the questionnaire to the locked protocol while variables go to the amendment being drafted", async () => {
    state.tables.protocol_versions = [{ id: "pv2", version_number: 2, status: "draft" }, { id: "pv1", version_number: 1, status: "registered" }];
    await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: Q, title: "Baseline", lang2: "", rows, addVariables: false });
    expect(state.rpcs[0].args.p_protocol_version).toBe("pv1");
  });
  it("can save without touching the protocol's variables", async () => {
    const r = await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: null, title: "", lang2: "", rows, addVariables: false });
    expect(state.applied).toHaveLength(0);
    expect(state.rpcs[0].args).toMatchObject({ p_questionnaire: null, p_title: "Questionnaire" });
    expect(r.message).toMatch(/1 of 2 questionnaire variables/);
  });
  it("refuses read-only members, broken questionnaires and bad ids", async () => {
    state.write = false;
    expect(await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: null, title: "x", lang2: "", rows, addVariables: false })).toEqual({ error: "You have read-only access to this project." });
    state.write = true;
    const bad = JSON.stringify([{ id: "a", section: "", text: "Packs", type: "integer", options: "", required: "yes", unit: "", showIfId: "gone", showIfValue: "Yes" }]);
    expect((await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: null, title: "x", lang2: "", rows: bad, addVariables: false })).error).toMatch(/^Fix this before saving/);
    expect(await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: "not-a-uuid", title: "x", lang2: "", rows, addVariables: false })).toEqual({ error: "That questionnaire was not found." });
    expect(state.rpcs).toHaveLength(0);
  });
  it("says when the project has no protocol to link to", async () => {
    state.tables.protocol_versions = [];
    const r = await saveProjectQuestionnaire({ studyId: STUDY, questionnaireId: null, title: "x", lang2: "", rows, addVariables: true });
    expect(state.applied).toHaveLength(0);
    expect(r.message).toMatch(/no protocol version yet/);
  });
});

describe("opening and listing", () => {
  it("opens the latest version as tool inputs", async () => {
    state.single = { study_questionnaire_versions: { version_number: 3, definition: { v: 1, title: "Baseline", language: "Luganda (lg)", rows: [{ id: "a", text: "Age" }] } } };
    const r = await openProjectQuestionnaire(STUDY, Q);
    expect(r).toEqual({ inputs: { title: "Baseline", lang2: "Luganda (lg)", rows: '[{"id":"a","text":"Age"}]' }, version: 3 });
    expect(await openProjectQuestionnaire(STUDY, "x")).toEqual({ error: "That questionnaire was not found." });
  });
  it("lists questionnaires with their latest version for members", async () => {
    state.tables.study_questionnaires = [{ id: Q, title: "Baseline", updated_at: "2026-12-15T00:00:00Z", study_questionnaire_versions: [{ version_number: 1 }, { version_number: 3 }] }];
    expect(await listProjectQuestionnaires(STUDY)).toEqual({ items: [{ id: Q, title: "Baseline", updatedAt: "2026-12-15T00:00:00Z", latestVersion: 3 }], canWrite: true });
    state.read = false;
    expect((await listProjectQuestionnaires(STUDY)).error).toMatch(/read-only/);
  });
});
