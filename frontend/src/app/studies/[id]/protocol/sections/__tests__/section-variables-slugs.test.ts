// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
beforeEach(() => { saved.length = 0; });
afterEach(() => { act(() => root?.unmount()); root = null; vi.useRealTimers(); });

const v = (id: string, name: string, slug: string, i: number): VariableRow =>
  ({ id, variable_name: name, variable_slug: slug, variable_type: "continuous", role: "covariate", unit: null, value_labels: null, measurement_timepoint: null, description: null, display_order: i, objective_refs: [] }) as VariableRow;

async function mount(variables: VariableRow[]) {
  vi.useFakeTimers();
  const el = document.createElement("div");
  document.body.appendChild(el);
  const changes: VariableRow[][] = [];
  const snapshot = { objectives: [], study_design: "", variables } as never;
  await act(async () => {
    root = createRoot(el);
    root.render(createElement(ProtocolLiveContext.Provider, { value: { update: () => {}, snapshot, studyId: "s1" } },
      createElement(SectionVariables, { versionId: "v1", studyId: "s1", variables, onChange: (rows: VariableRow[]) => changes.push(rows), readOnly: false })));
  });
  return { el, changes };
}

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(2000); });

describe("renaming a variable keeps its links", () => {
  it("saves a renamed variable with its old slug, and shows the new name to the framework and analyses", async () => {
    const { el, changes } = await mount([v("1", "Age", "age", 0), v("2", "Sex", "sex", 1)]);
    await act(async () => { type(el.querySelector('input[aria-label="Variable 1 name"]') as HTMLInputElement, "Age at enrolment"); });
    await flush();
    expect(saved.at(-1)!.rows.map((r) => [r.variable_name, r.variable_slug])).toEqual([["Age at enrolment", "age"], ["Sex", "sex"]]);
    expect(changes.at(-1)!.map((r) => [r.variable_name, r.variable_slug])).toEqual([["Age at enrolment", "age"], ["Sex", "sex"]]);
  });

  it("keeps the second variable's slug when the first of two same-named variables is removed", async () => {
    const { el } = await mount([v("1", "Weight", "weight", 0), v("2", "Weight", "weight_2", 1)]);
    await act(async () => { (el.querySelector('button[aria-label="Remove variable 1"]') as HTMLButtonElement).click(); });
    await flush();
    expect(saved.at(-1)!.rows.map((r) => r.variable_slug)).toEqual(["weight_2"]);
  });

  it("gives a new variable a unique slug, and keeps it once saved when the variable is renamed", async () => {
    const { el } = await mount([v("1", "Age", "age", 0)]);
    const add = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("Add variable"))!;
    await act(async () => { add.click(); });
    await act(async () => { type(el.querySelector('input[aria-label="Variable 2 name"]') as HTMLInputElement, "Age"); });
    await flush();
    expect(saved.at(-1)!.rows.map((r) => r.variable_slug)).toEqual(["age", "age_2"]);
    await act(async () => { type(el.querySelector('input[aria-label="Variable 2 name"]') as HTMLInputElement, "Age of mother"); });
    await flush();
    expect(saved.at(-1)!.rows.map((r) => [r.variable_name, r.variable_slug])).toEqual([["Age", "age"], ["Age of mother", "age_2"]]);
  });
});
