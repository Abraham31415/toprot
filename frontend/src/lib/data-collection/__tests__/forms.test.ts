import { describe, expect, it } from "vitest";
import { formAllowance, formState } from "../forms";

const usage = { plan: "free", max_open_forms: 1, open_forms: 1, max_responses_per_month: 100, responses_this_month: 12, max_storage_bytes: 1, team_tools: false, live_datasets: false };

describe("form allowance and state", () => {
  it("says how much of the plan is used, and when no more forms can open", () => {
    expect(formAllowance(usage)).toEqual({ text: "1 of 1 open form · 12 of 100 responses this month", full: true });
    expect(formAllowance({ ...usage, plan: "team", max_open_forms: null, open_forms: 7 })).toEqual({ text: "7 open forms · 12 of 100 responses this month", full: false });
    expect(formAllowance(null)).toBeNull();
  });
  it("labels the form and notices a newer saved version", () => {
    const form = { id: "f", questionnaire_id: "q", questionnaire_version_id: "v1", status: "open" as const, opened_at: null, closed_at: null };
    expect(formState(null, "v1", 1, null)).toEqual({ label: "Not published", newer: false });
    expect(formState(form, "v2", 2, 1)).toEqual({ label: "Open for entry (version 1)", newer: true });
    expect(formState({ ...form, status: "closed" }, "v1", 1, 1)).toEqual({ label: "Closed (version 1)", newer: false });
  });
});

describe("allowanceMeters storage", () => {
  it("adds a shared storage meter in bytes when the total is known, and says when it is full", async () => {
    const { allowanceMeters } = await import("../forms");
    const { bytesText } = await import("@/components/ds/usage-meter");
    expect(allowanceMeters(usage).map((m) => m.label)).toEqual(["Open forms", "Responses this month"]);
    const m = allowanceMeters({ ...usage, storage_used: 10 * 1048576, max_storage_bytes: 250 * 1048576 }).at(-1)!;
    expect(m).toMatchObject({ label: "Storage", unit: "bytes", used: 10 * 1048576, full: null });
    expect(allowanceMeters({ ...usage, storage_used: 5, max_storage_bytes: 5, storage_scope: "team" }).at(-1)).toMatchObject({ label: "Team storage", full: expect.stringMatching(/paused/) });
    expect([bytesText(250 * 1048576), bytesText(5 * 1073741824), bytesText(1.5 * 1048576)]).toEqual(["250 MB", "5 GB", "1.5 MB"]);
  });
});
