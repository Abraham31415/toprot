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
