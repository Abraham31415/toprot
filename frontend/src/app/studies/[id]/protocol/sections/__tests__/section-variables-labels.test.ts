// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const saved: { rows: Record<string, unknown>[] }[] = [];
vi.mock("@/app/studies/[id]/protocol/actions", () => ({
  saveVariables: async (_v: string, _s: string, rows: Record<string, unknown>[]) => { saved.push({ rows }); return { savedAt: Date.now() }; },
  saveProtocolSection: async () => ({ savedAt: Date.now() }),
}));
vi.mock("@/app/studies/[id]/protocol/sections/ai-suggest", () => ({
  useSuggest: () => ({ pending: false, result: null, runId: 0, run: () => {}, clear: () => {} }),
  SuggestButton: () => null, PickSuggestions: () => null, TextSuggestions: () => null,
}));

import { SectionVariables } from "@/app/studies/[id]/protocol/sections/section-variables";
import { ProtocolLiveContext } from "@/app/studies/[id]/protocol/protocol-context";
import type { VariableRow } from "@/lib/protocol/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; vi.useRealTimers(); });

const variables: VariableRow[] = [
  { id: "1", variable_name: "Sex", variable_slug: "sex", variable_type: "categorical", role: "covariate", unit: null, value_labels: { "1": "Male", "2": "Female" }, measurement_timepoint: null, description: null, display_order: 0, objective_refs: [] },
  { id: "2", variable_name: "Age", variable_slug: "age", variable_type: "continuous", role: "covariate", unit: "years", value_labels: null, measurement_timepoint: null, description: null, display_order: 1, objective_refs: [] },
] as VariableRow[];

describe("editing the Variables section keeps value labels", () => {
  it("keeps Sex's codes (from the Questionnaire Builder) when another variable is removed", async () => {
    vi.useFakeTimers();
    const el = document.createElement("div");
    document.body.appendChild(el);
    const snapshot = { objectives: [], study_design: "", variables } as never;
    await act(async () => {
      root = createRoot(el);
      root.render(createElement(ProtocolLiveContext.Provider, { value: { update: () => {}, snapshot, studyId: "s1" } },
        createElement(SectionVariables, { versionId: "v1", studyId: "s1", variables, onChange: () => {}, readOnly: false })));
    });
    const remove = el.querySelector('button[aria-label="Remove variable 2"]') as HTMLButtonElement;
    await act(async () => { remove.click(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(saved.length).toBeGreaterThan(0);
    const sex = saved.at(-1)!.rows.find((r) => r.variable_slug === "sex")!;
    expect(sex.value_labels).toEqual({ "1": "Male", "2": "Female" });
  });
});
