import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseFile } from "../parse";

// Stata and SPSS import (reorganisation plan, PR 28). The fixtures were written by pandas (Stata 114, 117, 118, 119) and pyreadstat
// (SPSS, uncompressed and compressed): 4 rows of id, sex (value labels), age (a label and a missing value), name and a visit date.
const fx = JSON.parse(readFileSync(path.join(__dirname, "fixtures/stats-files.json"), "utf8")) as Record<string, string>;
const file = (k: string) => new Uint8Array(Buffer.from(fx[k], "base64"));
const col = (r: Awaited<ReturnType<typeof parseFile>>, name: string) => r.dataset.columns[r.dataset.variables.findIndex((v) => v.name === name)];
const varOf = (r: Awaited<ReturnType<typeof parseFile>>, name: string) => r.dataset.variables.find((v) => v.name === name)!;

describe("Stata .dta import", () => {
  for (const v of ["114", "117", "118", "119"]) {
    it(`reads format ${v} with labels, value labels, missing values and dates`, async () => {
      const r = await parseFile(file(`dta${v}`), "study.dta");
      expect(r.report).toMatchObject({ format: "dta", rows: 4, columns: 5 });
      expect(col(r, "id")).toEqual([1, 2, 3, 4]);
      expect(col(r, "sex")).toEqual([1, 2, 2, null]);
      expect(varOf(r, "sex")).toMatchObject({ label: "Sex of respondent", valueLabels: { "1": "Male", "2": "Female" }, type: "numeric", measure: "nominal" });
      expect(col(r, "age")).toEqual([34.5, 41, null, 29.25]);
      expect(varOf(r, "age").label).toBe("Age in years");
      expect(col(r, "name")).toEqual(["Ann", "Bob", null, "Cléo"]);
      expect(varOf(r, "visit").type).toBe("date");
      expect(col(r, "visit")).toEqual(["2026-01-05", "2026-02-10", null, "2026-03-01"]);
    });
  }

  it("keeps to the plan's limits and refuses a file that is not Stata", async () => {
    await expect(parseFile(file("dta118"), "study.dta", {}, { maxRows: 2, maxColumns: 100, maxBytes: 1e7 })).rejects.toThrow(/rows/);
    await expect(parseFile(new TextEncoder().encode("id,age\n1,2"), "x.dta")).rejects.toThrow(/Stata/);
  });
});

describe("SPSS .sav import", () => {
  for (const k of ["savu", "savc"]) {
    it(`reads a ${k === "savc" ? "compressed" : "plain"} file with labels, value labels, user-missing codes, measures and dates`, async () => {
      const r = await parseFile(file(k), "study.sav");
      expect(r.report).toMatchObject({ format: "sav", rows: 4, columns: 5 });
      expect(col(r, "sex")).toEqual([1, 2, 2, 9]);
      expect(varOf(r, "sex")).toMatchObject({ label: "Sex of respondent", valueLabels: { "1": "Male", "2": "Female", "9": "Not stated" }, missingCodes: [9], measure: "nominal" });
      expect(col(r, "age")).toEqual([34.5, 41, null, 29.25]);
      expect(varOf(r, "age").measure).toBe("scale");
      expect(col(r, "name")).toEqual(["Ann", "Bob", null, "Cléo"]);
      expect(col(r, "visit")).toEqual(["2026-01-05", "2026-02-10", null, "2026-03-01"]);
    });
  }

  it("keeps long variable names and strings longer than 255 characters", async () => {
    const r = await parseFile(file("savlong"), "long.sav");
    expect(r.dataset.variables.map((v) => v.name)).toEqual(["a_very_long_variable_name_here", "notes"]);
    expect(col(r, "notes")).toEqual(["x".repeat(300), "short"]);
  });

  it("says how to handle zlib-compressed and damaged files", async () => {
    await expect(parseFile(file("savz"), "x.sav")).rejects.toThrow(/ZLIB/);
    await expect(parseFile(new TextEncoder().encode("hello"), "x.sav")).rejects.toThrow(/SPSS/);
  });
});
