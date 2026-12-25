// Regression (data audit, Dec 2026): the .xlsx reader turns a date-time cell into "YYYY-MM-DD" when its serial is a whole number (exactly midnight) and into
// "YYYY-MM-DDTHH:MM:SS" otherwise, so one date-time column ends up with two formats. The R and Stata scripts exported with the CSV
// parse the column with a single date-time format, so every midnight value becomes NA / missing there.
import { describe, expect, it } from "vitest";
import { exportDataset } from "@/lib/datastudio/write";
import { parseFile } from "@/lib/datastudio/parse";
import { rScript } from "@/lib/datastudio/write/scripts";
import type { Dataset } from "@/lib/datastudio/types";

const d: Dataset = { variables: [{ name: "seen_at", type: "date", measure: "scale" }], columns: [["2024-01-15T08:30:00", "2024-03-03T00:00:00"]] };

describe("date-time columns read from Excel", () => {
  it("keep one format, so a midnight value is still a date-time", async () => {
    const back = (await parseFile(exportDataset("xlsx", d, "t").bytes, "t.xlsx")).dataset;
    expect(back.columns[0]).toEqual(["2024-01-15T08:30:00", "2024-03-03T00:00:00"]);
  });
  it("the R script reads both kinds of value in a date-time column", async () => {
    const back = (await parseFile(exportDataset("xlsx", d, "t").bytes, "t.xlsx")).dataset;
    const script = rScript(back, "t.csv", "t");
    const usesSingleFormat = /as\.POSIXct\(df\[\["seen_at"\]\], format = "%Y-%m-%dT%H:%M:%S"/.test(script);
    const hasDateOnly = back.columns[0].some((c) => typeof c === "string" && !c.includes("T"));
    // as.POSIXct("2024-03-03", format = "%Y-%m-%dT%H:%M:%S") is NA in R.
    expect(usesSingleFormat && hasDateOnly).toBe(false);
  });
});
