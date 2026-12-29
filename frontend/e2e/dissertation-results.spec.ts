import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { adminClient, createProject, readSeed, signedInClient } from "./helpers/seed";
import { buildTemplateDoc } from "../src/lib/writing/templates";
import type { Doc } from "../src/lib/writing/doc";

// A dissertation fills in its own results: a Data Studio result linked to an objective is placed under that objective in the Findings
// chapter when the dissertation opens, once (not again after a reload). An AI draft of the results text can be accepted.
needsTestDatabase();

const OBJECTIVE = "To estimate the prevalence of cataract among adults with COPD";
const DRAFT = "Of the 200 participants, 42 (21.0%) had cataract.";

/** A project with one objective, a dataset, a saved result linked to the objective, and a dissertation started from the template. */
async function seed(email: string, userId: string) {
  const studyId = await createProject(await signedInClient(email), userId, "COPD and cataract (results)", "Cross-sectional");
  const db = adminClient();
  const must = <T,>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> => { if (r.error || !r.data) throw new Error(`${what}: ${r.error?.message}`); return r.data as NonNullable<T>; };
  const v = must(await db.from("protocol_versions").select("id").eq("study_id", studyId).single(), "protocol");
  const obj = must(await db.from("protocol_objectives").insert({ protocol_version_id: v.id, objective_type: "secondary", description: OBJECTIVE, display_order: 1 }).select("ref").single(), "objective");
  const ds = must(await db.from("ds_datasets").insert({ study_id: studyId, name: "COPD survey", source_format: "manual", created_by: userId }).select("id").single(), "dataset");
  const ver = must(await db.from("ds_versions").insert({
    dataset_id: ds.id, study_id: studyId, version_no: 1, storage_path: `${studyId}/${ds.id}/v1.json`, checksum: "0".repeat(64),
    n_rows: 200, n_cols: 1, bytes: 1000, variables: [], engine_version: "e2e",
  }).select("id").single(), "dataset version");
  must(await db.from("ds_datasets").update({ current_version_id: ver.id }).eq("id", ds.id).select("id").single(), "current version");
  const result = { tables: [{ title: "Prevalence of cataract", columns: ["Cataract", "n", "%"], rows: [["Yes", 42, 21], ["No", 158, 79]], kinds: ["text", "int", "num"] }] };
  const an = must(await db.from("ds_analyses").insert({
    study_id: studyId, dataset_id: ds.id, version_id: ver.id, method: "frequencies", title: "Cataract", config: { variable: "cataract" }, result,
    status: "completed", engine_version: "e2e", objective_ref: obj.ref, created_by: userId,
  }).select("id").single(), "analysis");
  const ms = must(await db.from("manuscripts").insert({
    study_id: studyId, title: "Dissertation", template: "dissertation", style_id: "apa", content: buildTemplateDoc("dissertation"), word_count: 0, created_by: userId,
  }).select("id").single(), "dissertation");
  return { studyId, msId: ms.id as string, analysisId: an.id as string, objectiveRef: obj.ref as string };
}

/** With E2E_SHOTS=1, a picture of the part of the page is printed to the log (the report cannot always be downloaded). */
async function shot(page: Page, info: TestInfo, name: string, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  const y = Math.max(0, a.y - 12);
  const png = await page.screenshot({ clip: { x: 0, y, width: page.viewportSize()!.width, height: Math.min(1600, b.y + b.height + 16 - y) } });
  await info.attach(name, { body: png, contentType: "image/png" });
  if (process.env.E2E_SHOTS === "1") console.log(`SHOT ${info.project.name}-${name} ${png.toString("base64")} END`);
}

test("a dissertation places its linked results under their objective, once", async ({ page }, info) => {
  const s = readSeed(info.project.name);
  const { studyId, msId, analysisId, objectiveRef } = await seed(s.email, s.userId);
  const errors = watchErrors(page);
  const table = page.locator(".manuscript-body table[data-linked-analysis]");

  await page.goto(`/studies/${studyId}/writing/${msId}`);
  await expect(page.getByText(/Results from Data Studio: placed 1 table/)).toBeVisible();
  const heading = page.locator(".manuscript-body h2", { hasText: `Specific objective 1: ${OBJECTIVE}` });
  await expect(heading).toBeVisible();
  await expect(table).toHaveCount(1);
  await expect(table).toContainText("158");
  // Saved before the reload (the status reads "All changes saved" only before the first save).
  await expect(page.getByText(/^Saved \d/)).toBeVisible();

  // Opening it again places nothing more.
  await page.reload();
  await expect(heading).toBeVisible();
  await expect(table).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "Results from Data Studio:" })).toHaveCount(0);

  // An AI draft of the results text (as Draft results text adds it), with a number that is not in the result.
  const db = adminClient();
  const { data: row } = await db.from("manuscripts").select("content").eq("id", msId).single();
  const content = row!.content as Doc;
  const at = content.content.findIndex((n) => n.type === "table") + 1;
  content.content.splice(at, 0, { type: "aiDraft", attrs: { objective: objectiveRef, analyses: [analysisId], untraced: ["18.5"] }, content: [{ type: "paragraph", content: [{ type: "text", text: DRAFT }] }] });
  await db.from("manuscripts").update({ content }).eq("id", msId);
  await page.reload();
  const draft = page.locator("[data-ai-draft]");
  await expect(draft).toContainText(DRAFT);
  await expect(draft.getByText("Not found in the results: 18.5.")).toBeVisible();
  await expectHealthyPage(page, errors, { heading: false });
  await shot(page, info, "results", heading, draft);

  await draft.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(draft).toHaveCount(0);
  await expect(page.locator(".manuscript-body").getByText(DRAFT)).toBeVisible();

  // Drafting more text starts from Insert.
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Draft results text", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Draft results text" });
  await expect(dialog.getByText("Specific objective 1")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Draft", exact: true })).toBeVisible();
  await shot(page, info, "draft-dialog", dialog.getByRole("heading", { name: "Draft results text" }), dialog.getByRole("button", { name: "Draft", exact: true }));
  await dialog.getByRole("button", { name: "Close" }).click();
  await expectHealthyPage(page, errors, { heading: false });
});
