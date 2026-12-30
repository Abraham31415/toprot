import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { exportDataset, DATASET_FORMATS, FORMAT_ENTITLEMENT } from "../write";
import { colLetter } from "../write/xlsx";
import { parseFile } from "../parse";
import type { Dataset } from "../types";

const d: Dataset = { variables: [
  { name: "id", type: "numeric", measure: "scale", role: "id" },
  { name: "sex", label: "Sex of patient", type: "numeric", measure: "nominal", valueLabels: { "1": "Male", "2": "Female", "9": "Unknown" }, missingCodes: [9] },
  { name: "age", label: "Age (years)", type: "numeric", measure: "scale", missingCodes: [99, -9], decimals: 1 },
  { name: "eye", type: "string", measure: "nominal", valueLabels: { R: "Right", L: "Left" } },
  { name: "notes", label: "Notes é ü 中", type: "string", measure: "nominal", missingCodes: ["NA"] },
  { name: "visit", type: "date", measure: "scale" },
  { name: "seen_at", type: "date", measure: "scale" },
  { name: "grade.score", type: "numeric", measure: "ordinal", valueLabels: { "0": "None", "1": "Mild", "2": "Severe" } },
], columns: [
  [1, 2, 3, 4], [1, 2, 9, null], [34.5, 99, 61, -9], ["R", "L", "R", null], ["fine", "NA", "with, comma and \"quote\"", "é ü 中"],
  ["2024-01-15", "2023-12-31", null, "1959-06-01"], ["2024-01-15T08:30:00", null, "2024-02-01T23:59:59", "2024-03-03T00:00:00"], [0, 1, 2, 1],
] };

const col = (x: Dataset, name: string) => x.columns[x.variables.findIndex((v) => v.name === name)];

describe("dataset exports", () => {
  it("lists every format with a plan entitlement", () => {
    for (const f of DATASET_FORMATS) expect(FORMAT_ENTITLEMENT[f.id]).toBeTruthy();
    expect(DATASET_FORMATS.map((f) => f.id).sort()).toEqual(Object.keys(FORMAT_ENTITLEMENT).sort());
    expect(DATASET_FORMATS.find((f) => f.id === "redcap")).toEqual({ id: "redcap", label: "REDCap (.zip)" }); // redcap.test.ts reads its files back
  });

  it("Stata: a valid 118 file that reads back with labels, missing values and dates", async () => {
    const f = exportDataset("dta", d, "Trial");
    const head = new TextDecoder("latin1").decode(f.bytes.subarray(0, 200));
    expect(head).toMatch(/<K>[^]{2}<\/K><N>[^]{8}<\/N><label>/);
    const back = (await parseFile(f.bytes, "x.dta")).dataset;
    expect(back.variables.map((v) => v.name)).toEqual(["id", "sex", "age", "eye", "notes", "visit", "seen_at", "grade_score"]);
    expect(col(back, "sex")).toEqual([1, 2, null, null]);
    expect(col(back, "age")).toEqual([34.5, null, 61, null]);
    expect(col(back, "notes")).toEqual(["fine", null, "with, comma and \"quote\"", "é ü 中"]);
    expect(col(back, "visit")).toEqual(["2024-01-15", "2023-12-31", null, "1959-06-01"]);
    expect(col(back, "seen_at")[0]).toMatch(/^2024-01-15T08:30/);
    expect(back.variables[1]).toMatchObject({ label: "Sex of patient", valueLabels: { "1": "Male", "2": "Female", "9": "Unknown" } });
    expect(f.notes.join(" ")).toMatch(/grade\.score → grade_score/);
  });

  it("SPSS: reads back with labels, user-missing codes, dates and long names", async () => {
    const f = exportDataset("sav", d, "Trial");
    expect(new TextDecoder().decode(f.bytes.subarray(0, 4))).toBe("$FL2");
    const back = (await parseFile(f.bytes, "x.sav")).dataset;
    expect(back.variables.map((v) => v.name)).toEqual(["id", "sex", "age", "eye", "notes", "visit", "seen_at", "grade.score"]);
    expect(back.variables[2].missingCodes?.map(Number).sort()).toEqual([-9, 99]);
    expect(col(back, "id")).toEqual([1, 2, 3, 4]);
    expect(col(back, "visit")).toEqual(["2024-01-15", "2023-12-31", null, "1959-06-01"]);
    expect(back.variables[3].valueLabels).toEqual({ R: "Right", L: "Left" });
    expect(back.variables[4].label).toBe("Notes é ü 中");
    expect(back.variables[7].measure).toBe("ordinal");
  });

  it("Excel: data and a Variables sheet, with codes or labels", async () => {
    const codes = await parseFile(exportDataset("xlsx", d, "Trial").bytes, "x.xlsx");
    expect(codes.report.sheets).toEqual(["Data", "Variables"]);
    expect(col(codes.dataset, "sex")).toEqual([1, 2, 9, null]);
    expect(col(codes.dataset, "visit").slice(0, 2)).toEqual(["2024-01-15", "2023-12-31"]);
    const labels = await parseFile(exportDataset("xlsx_labels", d, "Trial").bytes, "x.xlsx");
    expect(col(labels.dataset, "sex")).toEqual(["Male", "Female", "Unknown", null]);
    expect(colLetter(0)).toBe("A"); expect(colLetter(25)).toBe("Z"); expect(colLetter(26)).toBe("AA"); expect(colLetter(701)).toBe("ZZ"); expect(colLetter(702)).toBe("AAA");
  });

  it("R and Stata: a zip with the CSV and a script that applies labels and missing codes", () => {
    const r = unzipSync(exportDataset("r", d, "Trial").bytes);
    expect(Object.keys(r).sort()).toEqual(["Trial.R", "Trial.csv"]);
    const rs = strFromU8(r["Trial.R"]);
    expect(rs).toContain('df[["age"]][df[["age"]] %in% c(99, -9)] <- NA');
    expect(rs).toContain('factor(df[["sex"]], levels = c(1, 2, 9), labels = c("Male", "Female", "Unknown"))');
    expect(rs).toContain('ordered = TRUE');
    const s = unzipSync(exportDataset("do", d, "Trial").bytes);
    const csv = strFromU8(s["Trial.csv"]);
    expect(csv.split("\r\n")[0]).toBe("id,sex,age,eye,notes,visit,seen_at,grade_score");
    const doFile = strFromU8(s["Trial.do"]);
    expect(doFile).toContain('replace age = "" if inlist(age, "99", "-9")');
    expect(doFile).toContain("label define sex 1 `\"Male\"' 2 `\"Female\"' 9 `\"Unknown\"', replace");
    expect(doFile).toContain("format visit %td");
    expect(doFile).toContain("format seen_at %tc");
  });

  it("CSV with labels writes labels in place of codes", () => {
    const text = new TextDecoder().decode(exportDataset("csv_labels", d, "Trial").bytes);
    expect(text.split("\r\n")[1]).toBe("1,Male,34.5,Right,fine,2024-01-15,2024-01-15T08:30:00,None");
  });
});
