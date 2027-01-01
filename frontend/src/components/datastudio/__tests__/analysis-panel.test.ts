import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Dataset } from "@/lib/datastudio/types";
import { AnalysisPanel } from "../analysis-panel";

const dataset = { variables: [{ name: "age", type: "numeric", measure: "scale", role: "none" }], columns: [[30, 41]] } as unknown as Dataset;
const text = (props: { canRun: boolean; unsaved?: number }) =>
  renderToStaticMarkup(createElement(AnalysisPanel, { dataset, tier: "basic", running: false, onRun: () => {}, onSave: () => {}, ...props })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("why an analysis cannot run yet", () => {
  it("asks to save when there are unsaved steps, and never calls that read-only", () => {
    expect(text({ canRun: false, unsaved: 1 })).toMatch(/Save your unsaved step to run analyses\. Save version/);
    expect(text({ canRun: false, unsaved: 3 })).toContain("Save your 3 unsaved steps to run analyses.");
    expect(text({ canRun: false, unsaved: 1 })).not.toContain("read-only");
  });
  it("says read-only to someone who cannot edit, with nothing to save", () => {
    expect(text({ canRun: false })).toContain("You have read-only access to this project.");
    expect(text({ canRun: false })).not.toContain("Save version");
  });
  it("says neither when the analysis can run", () => {
    expect(text({ canRun: true })).not.toMatch(/read-only|Save version|unsaved/);
  });
});
