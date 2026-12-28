import { expect, test, type Page } from "@playwright/test";
import { needsTestDatabase } from "./helpers/env";
import { adminClient, readSeed } from "./helpers/seed";
import { textMark } from "../src/lib/protocol/background";

// The controls under an AI-drafted Background part: the AI draft tag, Accept, Add references and Draft, on one short line.
needsTestDatabase();

const DRAFT = "Without local figures, ROP screening plans in Uganda lean on studies from other settings. Data from this hospital would give "
  + "neonatologists, ophthalmologists and health planners the local evidence they need to set up or expand screening.";

/** Marks the study's justification as an unaccepted AI draft, as Draft does, then opens the Background section. */
async function openDraftedBackground(page: Page, studyId: string) {
  await page.goto(`/studies/${studyId}/protocol`);
  await expect(page.getByRole("heading", { name: "Study identity" })).toBeVisible();
  const db = adminClient();
  const { data: v, error } = await db.from("protocol_versions").select("id, background").eq("study_id", studyId)
    .order("version_number", { ascending: false }).limit(1).single();
  if (error || !v) throw new Error(`No protocol version: ${error?.message}`);
  const bg = (v.background ?? {}) as Record<string, unknown> & { ai?: Record<string, string> };
  const { error: saveError } = await db.from("protocol_versions")
    .update({ background: { ...bg, justification: DRAFT, ai: { ...(bg.ai ?? {}), justification: textMark(DRAFT) } } }).eq("id", v.id);
  if (saveError) throw new Error(saveError.message);
  await page.reload();
  await page.getByRole("button", { name: /Background/ }).first().click();
  await expect(page.getByRole("heading", { name: "Background and scope" })).toBeVisible();
}

/** A picture of the justification part and the controls under it, kept in the test report. */
async function shot(page: Page, path: string) {
  const label = page.getByText("Why this study is needed", { exact: false }).first();
  const below = page.getByText(/Cite references|references? cited/).nth(4);
  await label.scrollIntoViewIfNeeded();
  const top = (await label.boundingBox())!;
  const end = (await below.boundingBox())!;
  const width = page.viewportSize()!.width;
  const y = top.y - 8;
  const img = await page.screenshot({ path, type: "jpeg", quality: 80, clip: { x: 0, y, width: Math.min(width, 1000), height: end.y + end.height + 12 - y } });
  // Temporary: the picture in the log, to read it back from the run.
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${path.split("/").pop()} ${i / 4000} ${b64.slice(i, i + 4000)}`);
  return path;
}

// Temporary: pictures of the row as it is on master, for the before-and-after in the PR.
test("picture of the AI-drafted part's controls", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  await openDraftedBackground(page, seed.studyId);
  await info.attach("row", { path: await shot(page, info.outputPath(`ai-draft-row-${info.project.name}.jpg`)), contentType: "image/jpeg" });
});
