import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { adminClient, createProject, readSeed, signedInClient } from "./helpers/seed";
import { encodeDataset } from "../src/lib/datastudio/codec";
import type { Dataset } from "../src/lib/datastudio/types";

// "Analyse with AI" in Data Studio, without AI: the protocol's own plan, run from the panel. Running stays in the Statistical
// Laboratory, and a reload comes back to it with the panel and its ticked results (it used to drop the person on the Data Manager).
needsTestDatabase();

const SURVEY: Dataset = {
  variables: [
    { name: "cataract", label: "Cataract", type: "string", measure: "nominal" },
    { name: "sex", label: "Sex", type: "string", measure: "nominal" },
  ],
  columns: [["Yes", "No", "No", "Yes", "No", "No", "No", "Yes"], ["F", "M", "F", "F", "M", "M", "F", "M"]],
};

async function seed(email: string, userId: string) {
  const studyId = await createProject(await signedInClient(email), userId, "Eye survey (Analyse)", "Cross-sectional");
  const db = adminClient();
  const must = <T,>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> => { if (r.error || !r.data) throw new Error(`${what}: ${r.error?.message}`); return r.data as NonNullable<T>; };
  const v = must(await db.from("protocol_versions").select("id").eq("study_id", studyId).single(), "protocol");
  const obj = must(await db.from("protocol_objectives").insert({ protocol_version_id: v.id, objective_type: "secondary", description: "To estimate the prevalence of cataract", display_order: 1 }).select("ref").single(), "objective");
  must(await db.from("protocol_versions").update({ analysis_plan: [{ objective_ref: obj.ref, outcome: "cataract", exposure: "", method: "", method_id: "frequencies" }] }).eq("id", v.id).select("id").single(), "analysis plan");
  const { gz, checksum } = await encodeDataset(SURVEY);
  const ds = must(await db.from("ds_datasets").insert({ study_id: studyId, name: "Eye survey", source_format: "manual", created_by: userId }).select("id").single(), "dataset");
  const path = `${studyId}/${ds.id}/v1.json.gz`;
  const stored = await db.storage.from("ds-data").upload(path, gz, { contentType: "application/gzip" });
  if (stored.error) throw new Error(`dataset file: ${stored.error.message}`);
  const ver = must(await db.from("ds_versions").insert({
    dataset_id: ds.id, study_id: studyId, version_no: 1, storage_path: path, checksum, n_rows: 8, n_cols: 2, bytes: gz.length, variables: SURVEY.variables, engine_version: "e2e",
  }).select("id").single(), "dataset version");
  must(await db.from("ds_datasets").update({ current_version_id: ver.id }).eq("id", ds.id).select("id").single(), "current version");
  return { studyId, datasetId: ds.id as string };
}

test("analyses run from the Analyse panel stay in the Statistical Laboratory, also after a reload", async ({ page }, info) => {
  const s = readSeed(info.project.name);
  const { studyId, datasetId } = await seed(s.email, s.userId);
  const errors = watchErrors(page), panel = page.locator("#analyse-panel"), lab = page.getByRole("button", { name: "Statistical Laboratory" });

  await page.goto(`/studies/${studyId}/data/${datasetId}`);
  await lab.click();
  await page.getByRole("button", { name: "Analyse with AI" }).click();
  await panel.getByRole("button", { name: "Use the protocol's plan" }).click();
  await expect(panel.getByText("Frequency tables")).toBeVisible();
  await panel.getByRole("button", { name: "Run 1 analysis" }).click();
  await expect(panel.getByRole("button", { name: "Open" })).toBeVisible();
  // The results panel shows the run straight away: open beside the plan on a laptop, as a small bar on a phone.
  await expect(page.getByRole("dialog", { name: "Results panel" }).or(page.getByRole("button", { name: "Show results panel" }))).toBeVisible();
  await expect(lab).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/section=analyze&panel=analyse/);
  await info.attach("analyse-run", { body: await page.screenshot(), contentType: "image/png" });

  await page.reload();
  await expect(lab).toHaveAttribute("aria-current", "page");
  await expect(panel.getByRole("button", { name: "Open" })).toBeVisible();
  await expectHealthyPage(page, errors, { heading: false });
  await panel.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("button", { name: "Results and Reporting" })).toHaveAttribute("aria-current", "page");

  // AI about a result sits under the result, as a conversation with quick starts and the objective it answers; there is no separate
  // AI Research Analyst section.
  await expect(page.getByRole("button", { name: "AI Research Analyst" })).toHaveCount(0);
  const ai = page.getByRole("region", { name: "AI about this result" });
  await expect(ai.getByRole("button", { name: "Explain" })).toBeVisible();
  await expect(ai.getByRole("button", { name: "Results for Specific 1" })).toBeVisible();
  await expect(ai.getByRole("button", { name: "Ask", exact: true })).toBeDisabled();
  await ai.getByLabel("Ask about this result").fill("Why is the percentage so high?");
  await expect(ai.getByRole("button", { name: "Ask", exact: true })).toBeEnabled();
  await info.attach("ask-ai", { body: await page.screenshot(), contentType: "image/png" });
});
