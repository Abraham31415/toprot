// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The calculator page with its real save action, against a small double of the database that holds one protocol.
const db: { version: { id: string; study_design: string } | null; saved: Record<string, unknown>[] } = { version: null, saved: [] };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/components/analytics/tracker", () => ({ trackCalculator: vi.fn() }));
vi.mock("@/lib/collab/access", () => ({ listWritableStudies: async () => [] }));
vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: async () => ({ id: "u1" }) }));
vi.mock("@/lib/protocol/sample-size-engine", () => ({
  runSampleSizeCalculation: async () => ({
    result: { n_per_group: null, n_before_dropout: 385, n_total: 428, formula_label: "n", citation: "Cochran 1977", stress_test: { dropout_rates: [], effect_sizes: [], matrix: [] } },
  }),
}));
vi.mock("@/components/stress-test-table", () => ({ StressTestTable: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => {
        const chain: Record<string, unknown> = {};
        for (const m of ["eq", "in", "order", "limit"]) chain[m] = () => chain;
        chain.single = async () => ({ data: db.version });
        return chain;
      },
      update: (patch: Record<string, unknown>) => ({ eq: async () => { db.saved.push(patch); return { error: null }; } }),
    }),
  }),
}));

import { CalculatorClient } from "../calculator-client";
import { SECTION_LABELS } from "@/lib/protocol/quality";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeEach(() => { db.version = { id: "v1", study_design: "Descriptive cross-sectional study" }; db.saved = []; });
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; });

/** Calculates, then presses Save, and returns what the page says. */
async function save(): Promise<string> {
  const el = document.body.appendChild(document.createElement("div"));
  await act(async () => { root = createRoot(el); root.render(createElement(CalculatorClient, { isSignedIn: true, studies: [{ id: "s1", title: "Myopia among school children" }] })); });
  for (const label of ["Calculate", "Save"]) {
    await act(async () => { [...el.querySelectorAll("button")].find((b) => b.textContent === label)!.click(); });
  }
  return el.textContent ?? "";
}

describe("saving a sample size to a study", () => {
  it("names the section it went to, as the protocol builder does", async () => {
    expect(await save()).toContain(`Saved to the ${SECTION_LABELS.sample_size} section of that study's protocol.`);
    expect(db.saved).toMatchObject([{ calculated_sample_size: 428 }]);
  });

  it("gives the reason when it could not be saved", async () => {
    db.version = null;
    const text = await save();
    expect(text).toContain("This study has no draft protocol to save into.");
    expect(text).not.toContain("Saved to");
  });
});
