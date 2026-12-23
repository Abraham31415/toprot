import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const state: { linked: Row | null; later: Row[] } = { linked: null, later: [] };

function query(single: () => unknown, many: () => unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "gt", "limit", "is"]) q[m] = () => q;
  q.maybeSingle = async () => single();
  q.then = (r: (v: unknown) => unknown) => Promise.resolve(many()).then(r);
  return q;
}
const db = { from: () => ({ select: () => query(() => ({ data: state.linked, error: null }), () => ({ data: state.later, error: null })) }) };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db }));
vi.mock("@/lib/collab/access", () => ({ requireProject: async () => ({ ok: true, supabase: db, userId: "u1", role: "owner", canWrite: true, isOwner: true }) }));

import { getResultChart } from "../actions";

const STUDY = "11111111-1111-4111-8111-111111111111", A1 = "22222222-2222-4222-8222-222222222222", A2 = "33333333-3333-4333-8333-333333333333";
const km = (n: number) => ({ kind: "step", title: "Kaplan-Meier survival", xLabel: "t", yLabel: "S", series: [{ name: `n=${n}`, points: [[0, 1], [5, 0.5]] }] });
const run = (id: string, version: number, charts: Row[], config: Row = { time: "t" }) => ({ id, title: "Survival", status: "completed", dataset_id: "d1", method: "kaplan_meier", config, created_at: `2026-12-2${version}T00:00:00Z`, result: { charts }, ds_versions: { version_no: version } });

beforeEach(() => { state.linked = null; state.later = []; });

describe("getResultChart", () => {
  it("returns the saved analysis's chart", async () => {
    state.linked = run(A1, 1, [km(10)]);
    const r = await getResultChart(STUDY, A1, 0, "Kaplan-Meier survival");
    expect(r.chart).toMatchObject({ version: 1, analysisTitle: "Survival", data: { kind: "step", series: [{ name: "n=10" }] } });
  });
  it("follows a newer run of the same analysis, finding the chart by its title", async () => {
    state.linked = run(A1, 1, [km(10)]);
    state.later = [run(A2, 2, [{ kind: "box", title: "Other" }, km(20)])];
    const r = await getResultChart(STUDY, A1, 0, "Kaplan-Meier survival");
    expect(r.chart).toMatchObject({ version: 2, data: { series: [{ name: "n=20" }] } });
  });
  it("ignores a later run with other settings, and says when the chart is gone", async () => {
    state.linked = run(A1, 1, [km(10)]);
    state.later = [run(A2, 2, [km(20)], { time: "other" })];
    expect((await getResultChart(STUDY, A1, 0)).chart).toMatchObject({ version: 1 });
    state.linked = run(A1, 1, []);
    state.later = [];
    expect((await getResultChart(STUDY, A1, 0)).error).toMatch(/no longer in the analysis/);
    state.linked = null;
    expect((await getResultChart(STUDY, A1, 0)).error).toMatch(/no longer in Data Studio/);
    expect((await getResultChart(STUDY, "nope", 0)).error).toBe("Unknown chart.");
  });
});
