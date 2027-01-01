import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { adminClient, createProject, readSeed, signedInClient } from "./helpers/seed";
import { encodeDataset } from "../src/lib/datastudio/codec";
import type { Dataset } from "../src/lib/datastudio/types";

// "Prepare with AI" in Data Studio, without AI: both eyes combined by fixed rules and a column from conditions the person ticks, then
// saved as a version the server recomputes. The plans AI returns are tested in src/lib/datastudio/prepare/__tests__.
needsTestDatabase();

const yesNo = { type: "numeric", measure: "nominal", valueLabels: { "0": "No", "1": "Yes" } } as const;
const CLINIC: Dataset = {
  variables: [
    { name: "patient_id", label: "Patient ID", type: "string", measure: "nominal", role: "id" },
    { name: "cataract_re", label: "Cataract (right eye)", ...yesNo }, { name: "cataract_le", label: "Cataract (left eye)", ...yesNo },
    { name: "stroke", label: "Stroke", ...yesNo }, { name: "heart_disease", label: "Heart disease", ...yesNo },
  ],
  columns: [["EX-1", "EX-2", "EX-3", "EX-4"], [1, 0, 0, 0], [0, 0, null, 1], [0, 1, 0, null], [0, 0, 0, 0]],
};

async function seed(email: string, userId: string) {
  const studyId = await createProject(await signedInClient(email), userId, "Eye clinic (Prepare)", "Cross-sectional");
  const db = adminClient();
  const id = (r: { data: { id: string } | null; error: { message: string } | null }, what: string) => { if (r.error || !r.data) throw new Error(`${what}: ${r.error?.message}`); return r.data.id; };
  const { gz, checksum } = await encodeDataset(CLINIC);
  const datasetId = id(await db.from("ds_datasets").insert({ study_id: studyId, name: "Eye clinic", source_format: "manual", created_by: userId }).select("id").single(), "dataset");
  const path = `${studyId}/${datasetId}/v1.json.gz`;
  const stored = await db.storage.from("ds-data").upload(path, gz, { contentType: "application/gzip" });
  if (stored.error) throw new Error(`dataset file: ${stored.error.message}`);
  const versionId = id(await db.from("ds_versions").insert({
    dataset_id: datasetId, study_id: studyId, version_no: 1, storage_path: path, checksum, n_rows: 4, n_cols: 5, bytes: gz.length, variables: CLINIC.variables, engine_version: "e2e",
  }).select("id").single(), "dataset version");
  id(await db.from("ds_datasets").update({ current_version_id: versionId }).eq("id", datasetId).select("id").single(), "current version");
  return { studyId, datasetId };
}

test("columns made in the Prepare panel are counted first, added, and saved as a version", async ({ page }, info) => {
  const s = readSeed(info.project.name);
  const { studyId, datasetId } = await seed(s.email, s.userId);
  const errors = watchErrors(page), panel = page.locator("#prepare-panel"), open = () => page.getByRole("button", { name: "Prepare with AI" }).click();

  await page.goto(`/studies/${studyId}/data/${datasetId}`);
  await expect(page.getByText(/thing(s)? to look at in your data/)).toBeVisible();
  await open();
  await panel.getByText("Cataract is recorded for the right and the left eye. Combine them.").click();
  await panel.getByRole("button", { name: "Prepare", exact: true }).click();
  // Patient 3 has no cataract on the right and a blank on the left, so either eye is not known.
  await expect(panel.getByText("No 1 · Yes 2 · Blank 1")).toBeVisible();
  await info.attach("prepare-eyes", { body: await page.screenshot(), contentType: "image/png" });
  await panel.getByRole("button", { name: "Add 1 column" }).click();
  await expect(panel.getByText("cataract_either added")).toBeVisible();

  await panel.getByRole("button", { name: "Change", exact: true }).click();
  await panel.getByRole("button", { name: "Browse all tasks" }).click();
  await panel.getByRole("button", { name: "Any of these conditions" }).click();
  await panel.getByLabel("What do you want to do with your data?").fill("One yes/no column that is yes for a patient with any of these: stroke, heart disease");
  await panel.getByRole("button", { name: "Choose the columns myself" }).click();
  await expect(panel.getByRole("button", { name: "Add column" })).toBeDisabled();
  await panel.getByLabel("Not asked, not examined or not known").check();
  await info.attach("prepare-any", { body: await page.screenshot(), contentType: "image/png" });
  await panel.getByRole("button", { name: "Add column" }).click();
  await expectHealthyPage(page, errors, { heading: false });
  await panel.getByRole("button", { name: "Close" }).click();

  await expect(page.getByText("2 unsaved steps")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /any_condition/ })).toContainText("New");
  // Analyses wait for a saved version. Saving from there says so, and keeps what was chosen.
  await page.getByRole("button", { name: "Statistical Laboratory" }).click();
  const menu = page.getByRole("combobox", { name: "All methods" });
  if (await menu.isVisible()) await menu.selectOption({ label: "Frequency tables" });
  else await page.getByRole("button", { name: "Frequency tables" }).click();
  const method = page.getByRole("region", { name: "Frequency tables" }), any = method.getByRole("checkbox", { name: /any_condition/ });
  await any.check();
  await expect(method.getByText("Save your 2 unsaved steps to run analyses.")).toBeVisible();
  await expect(method.getByRole("button", { name: "Run analysis" })).toBeDisabled();
  await method.getByRole("button", { name: "Save version" }).click();
  await expect(page.getByRole("combobox", { name: "Version", exact: true }).locator("option:checked")).toHaveText("v2 (current)");
  await expect(page.getByText("Saved as version 2.")).toBeVisible();
  await expect(method.getByRole("button", { name: "Run analysis" })).toBeEnabled();
  await expect(any).toBeChecked();
  const { data } = await adminClient().from("ds_versions").select("variables, operations").eq("dataset_id", datasetId).eq("version_no", 2).single();
  expect((data!.variables as { name: string; label?: string }[]).slice(5)).toMatchObject([{ name: "cataract_either", label: "Cataract: either eye" }, { name: "any_condition", label: "Any of: Stroke, Heart disease" }]);
  expect((data!.operations as { op: string }[]).map((o) => o.op)).toEqual(["compute", "compute"]);
  await expectHealthyPage(page, errors, { heading: false });
});
