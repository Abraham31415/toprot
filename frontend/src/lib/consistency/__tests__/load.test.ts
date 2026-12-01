import { describe, expect, it } from "vitest";
import { loadConsistencyInput } from "../load";

const S = "11111111-1111-4111-8111-111111111111";
const R1 = "22222222-2222-4222-8222-222222222222";
const tables: Record<string, unknown> = {
  protocol_versions: { id: "pv", version_number: 3, status: "draft", study_design: "Cohort", calculated_sample_size: 120, significance_level: "0.05", statistical_methods: "Cox regression", primary_analysis: null },
  protocol_variables: [{ variable_name: "Death", variable_slug: "death", variable_type: "binary", role: "outcome" }],
  ds_datasets: [{ id: "d1", name: "Cohort", current_version_id: "v1" }, { id: "d2", name: "Empty", current_version_id: null }],
  ds_versions: [{ id: "v1", n_rows: 80, variables: [{ name: "death", type: "numeric" }, { name: "visit", type: "date" }, { name: "site", type: "text" }] }],
  ds_analyses: [{ method: "cox", config: { conf: 0.9 }, dataset_id: "d1" }, { method: "describe", config: {}, dataset_id: "d1" }],
  manuscripts: [{ id: "m1", title: "Paper", content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "citation", attrs: { items: [{ id: R1 }] } }] }] } }],
  study_references: [{ id: R1 }],
  ds_variable_mappings: [{ variable_slug: "death", dataset_id: "d1", column_name: "died" }],
  reporting_checklist_items: [{ checklist: "strobe", item_key: "1", status: "reported" }, { checklist: "strobe", item_key: "2", status: "unsure" }],
};
function fake() {
  const chain = (t: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "in", "order", "limit"]) c[m] = () => c;
    c.maybeSingle = async () => ({ data: tables[t] ?? null, error: null });
    (c as { then: unknown }).then = (res: (v: unknown) => unknown) => res({ data: tables[t] ?? [], error: null });
    return c;
  };
  return { from: chain, rpc: async () => ({ data: [{ link_id: "33333333-3333-4333-8333-333333333333" }], error: null }) };
}

describe("loading the consistency report's inputs", () => {
  it("reads the latest protocol, current dataset versions, analyses, manuscripts, references, checklist marks and variable mappings", async () => {
    const i = await loadConsistencyInput(fake() as never, S);
    expect(i.protocol).toMatchObject({ version: 3, status: "draft", sampleSize: 120, significance: 0.05, variables: [{ slug: "death", type: "binary", role: "outcome" }] });
    expect(i.datasets).toEqual([{ id: "d1", name: "Cohort", rows: 80, variables: [{ name: "death", type: "numeric" }, { name: "visit", type: "date" }, { name: "site", type: "string" }] }]);
    expect(i.analyses).toEqual([{ method: "cox", conf: 0.9, dataset: "d1" }, { method: "describe", conf: null, dataset: "d1" }]);
    expect(i.manuscripts).toEqual([{ id: "m1", title: "Paper", citedIds: [R1], linkedAnalysisIds: [] }]);
    expect(i.referenceIds).toEqual([R1, "33333333-3333-4333-8333-333333333333"]);
    expect(i.mappings).toEqual([{ slug: "death", datasetId: "d1", column: "died" }]);
    expect(i.checklists).toEqual([{ id: "strobe", name: "STROBE", total: 22, reported: 1, notApplicable: 0, unsure: 1 }]);
  });
});
