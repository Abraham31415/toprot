import { beforeEach, describe, expect, it, vi } from "vitest";

// A fake database that, like PostgREST, returns only the columns a select asks for.
type Row = Record<string, unknown>;
const state: { tables: Record<string, Row[]>; rpcs: { fn: string; args: Row }[]; version: Row } = { tables: {}, rpcs: [], version: {} };
const pick = (row: Row, cols: string) => (cols.trim() === "*" ? row : Object.fromEntries(cols.split(",").map((c) => c.trim()).map((c) => [c, row[c]])));

vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: async () => ({ id: "u1", role: "student" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Row) => { state.rpcs.push({ fn, args }); return { error: null }; },
    from: (table: string) => ({
      select: (cols: string) => {
        const chain: Record<string, unknown> = {};
        for (const m of ["eq", "order", "limit"]) chain[m] = () => chain;
        chain.single = async () => ({ data: state.version });
        chain.then = (res: (v: unknown) => unknown) => res({ data: (state.tables[table] ?? []).map((r) => pick(r, cols)) });
        return chain;
      },
    }),
  }),
}));
vi.mock("@/lib/collab/access", async () => {
  const { createClient } = await import("@/lib/supabase/server");
  return {
    requireProject: async () => ({ ok: true, supabase: await createClient(), userId: "u1", role: "owner", canWrite: true, isOwner: true }),
    listWritableStudies: async () => [],
  };
});

import { applyToolAction } from "@/app/tools/actions";

const questionInputs = {
  framework: "pico", population: "Children aged 6 to 59 months", exposure: "Vitamin A supplementation", comparator: "No supplementation",
  outcome: "Incidence of severe diarrhoea", outcomeType: "binary", setting: "Mulago Hospital", covariates: "Age\nSex",
};
const REF = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  state.version = { id: "v1", status: "draft" };
  state.rpcs = [];
  state.tables = {
    protocol_objectives: [{ objective_type: "secondary", description: "Existing specific objective", display_order: 0, ref: REF, research_question: "What is the prevalence?" }],
    protocol_variables: [{ variable_name: "Age", variable_slug: "age", variable_type: "continuous", role: "covariate", unit: "years", value_labels: null, measurement_timepoint: null, description: null, display_order: 0, objective_refs: [REF] }],
  };
});

describe("Research Toolkit 'Add to protocol' keeps existing objective links", () => {
  it("re-sends each existing objective's ref and research question", async () => {
    await applyToolAction("s1", "research-question-builder", questionInputs, 2);
    const rows = state.rpcs[0].args.rows as Row[];
    const existing = rows.find((r) => r.description === "Existing specific objective")!;
    // Without the ref the database gives the objective a new one, so every variable, planned analysis, sample size and
    // Data Studio result linked to it loses its link; without research_question the objective's question is erased.
    expect(existing.ref).toBe(REF);
    expect(existing.research_question).toBe("What is the prevalence?");
  });
  it("re-sends each existing variable's objective links", async () => {
    await applyToolAction("s1", "research-question-builder", questionInputs, 3);
    const rows = state.rpcs[0].args.rows as Row[];
    expect(rows.find((r) => r.variable_slug === "age")!.objective_refs).toEqual([REF]);
  });
});
