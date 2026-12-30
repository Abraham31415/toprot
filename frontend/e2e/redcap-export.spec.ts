import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { adminClient, createProject, readSeed, signedInClient } from "./helpers/seed";
import { encodeDataset } from "../src/lib/datastudio/codec";
import type { Dataset } from "../src/lib/datastudio/types";

// Data Studio's REDCap export, from the menu to the downloaded zip: the plan check on the server lets a Pro project through, both files have
// the same fields, and the screen says to use a new, empty project. Every kind of value is tested in
// src/lib/datastudio/__tests__/redcap.test.ts.
needsTestDatabase();

const SURVEY: Dataset = {
  variables: [
    { name: "Child.ID", label: "Child's study number", type: "string", measure: "nominal", role: "id" },
    { name: "Glasses", label: "Wears glasses now", type: "numeric", measure: "nominal", valueLabels: { "0": "No", "1": "Yes", "9": "Don't know" }, missingCodes: [9] },
    { name: "Visit_date", label: "Date of the visit", type: "date", measure: "scale", missingCodes: ["NA"] },
    { name: "Note", type: "string", measure: "nominal" },
  ],
  columns: [["EYE-1", "EYE-2", "EYE-3"], [1, 0, 9], ["2026-03-01", "NA", "2026-03-15"], ["Came with her brother, who reads to her", "=1+1", null]],
};

/** A project with the survey as a dataset, stored the way an import stores it. */
async function seed(email: string, userId: string) {
  const studyId = await createProject(await signedInClient(email), userId, "School eye survey (REDCap)", "Cross-sectional");
  const db = adminClient();
  const id = (r: { data: { id: string } | null; error: { message: string } | null }, what: string) => { if (r.error || !r.data) throw new Error(`${what}: ${r.error?.message}`); return r.data.id; };
  const { gz, checksum } = await encodeDataset(SURVEY);
  const datasetId = id(await db.from("ds_datasets").insert({ study_id: studyId, name: "School eye survey", source_format: "manual", created_by: userId }).select("id").single(), "dataset");
  const path = `${studyId}/${datasetId}/v1.json.gz`;
  const stored = await db.storage.from("ds-data").upload(path, gz, { contentType: "application/gzip" });
  if (stored.error) throw new Error(`dataset file: ${stored.error.message}`);
  const versionId = id(await db.from("ds_versions").insert({
    dataset_id: datasetId, study_id: studyId, version_no: 1, storage_path: path, checksum, n_rows: 3, n_cols: 4, bytes: gz.length, variables: SURVEY.variables, engine_version: "e2e",
  }).select("id").single(), "dataset version");
  id(await db.from("ds_datasets").update({ current_version_id: versionId }).eq("id", datasetId).select("id").single(), "current version");
  return { studyId, datasetId };
}

test("a dataset downloads as a data dictionary and its data, for REDCap", async ({ page }, info) => {
  const s = readSeed(info.project.name);
  const { studyId, datasetId } = await seed(s.email, s.userId);
  const errors = watchErrors(page);

  await page.goto(`/studies/${studyId}/data/${datasetId}`);
  await page.getByLabel("Export format").selectOption({ label: "REDCap (.zip)" });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("School eye survey v1 REDCap.zip");

  const files = Object.fromEntries(Object.entries(unzipSync(await readFile(await download.path()))).map(([name, bytes]) => [name, strFromU8(bytes)]));
  const [dictionary, data, steps] = ["1 School eye survey v1 data dictionary.csv", "2 School eye survey v1 data.csv", "Read me first.txt"];
  expect(Object.keys(files)).toEqual([dictionary, data, steps]);
  expect(files[data]).toBe("child_id,glasses,visit_date,note\r\nEYE-1,1,2026-03-01,\"Came with her brother, who reads to her\"\r\nEYE-2,0,,=1+1\r\nEYE-3,9,2026-03-15,\r\n");
  expect(files[dictionary].trim().split("\r\n").slice(1).map((line) => line.split(",").filter((_, i) => i === 0 || i === 3))).toEqual([["child_id", "text"], ["glasses", "radio"], ["visit_date", "text"], ["note", "text"]]);
  expect(files[steps]).toContain("create a new, empty project");

  const told = page.getByRole("status").filter({ hasText: "REDCap" });
  await expect(told).toContainText("Exported. Use a new, empty REDCap project");
  await expect(told).toContainText("\"child_id\" is the record ID.");
  await expect(told).toContainText("\"visit_date\": 1 cell is empty in REDCap");
  await info.attach("redcap-export", { body: await page.screenshot(), contentType: "image/png" });
  await expectHealthyPage(page, errors, { heading: false });
});
