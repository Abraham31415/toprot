import { describe, expect, it } from "vitest";
import { LIMIT_AREAS, fieldOf, shownValue, storedValue } from "../plan-limits";
import { allowanceMeters } from "@/lib/data-collection/forms";

describe("plan limits page", () => {
  it("shows megabytes and yes/no, and reads them back in stored units", () => {
    const mb = fieldOf("pdf_library", "max_storage_bytes")!;
    expect(shownValue(mb, 262144000)).toBe("250");
    expect(storedValue(mb, "250")).toEqual({ value: 262144000 });
    const bool = fieldOf("data_collection", "team_tools")!;
    expect(shownValue(bool, true)).toBe("1");
    expect(storedValue(bool, "0")).toEqual({ value: 0 });
  });

  it("allows no limit only where the column does", () => {
    expect(storedValue(fieldOf("data_collection", "max_open_forms")!, "")).toEqual({ value: null });
    expect("error" in storedValue(fieldOf("data_studio", "max_rows")!, "")).toBe(true);
    expect("error" in storedValue(fieldOf("data_studio", "max_rows")!, "1.5")).toBe(true);
  });

  it("covers the three areas", () => {
    expect(LIMIT_AREAS.map((a) => a.area)).toEqual(["data_collection", "data_studio", "pdf_library"]);
  });
});

describe("data collection meters", () => {
  it("say when the plan's forms or responses are used up", () => {
    const m = allowanceMeters({ plan: "free", max_open_forms: 1, open_forms: 1, max_responses_per_month: 100, responses_this_month: 40, max_storage_bytes: 1, team_tools: false, live_datasets: false });
    expect(m[0]).toMatchObject({ label: "Open forms", used: 1, max: 1 });
    expect(m[0].full).toMatch(/Close a form/);
    expect(m[1].full).toBeNull();
  });
});
