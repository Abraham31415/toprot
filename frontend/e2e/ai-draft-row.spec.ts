import { expect, test, type Page } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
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
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${path.split("/").pop()} ${i / 4000} ${b64.slice(i, i + 4000)}`);
  return path;
}

test("an AI-drafted part keeps its controls on one short line", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await openDraftedBackground(page, seed.studyId);
  await expectHealthyPage(page, errors);

  const tag = page.locator("summary", { hasText: "AI draft" });
  await expect(tag).toHaveCount(1);
  const accept = page.getByRole("button", { name: "Accept the AI draft" });
  const add = page.getByRole("button", { name: "Add references" }).nth(4);
  const draft = page.getByRole("button", { name: "Draft" }).nth(4);
  await info.attach("row", { path: await shot(page, info.outputPath(`ai-draft-row-${info.project.name}.jpg`)), contentType: "image/jpeg" });

  // One line: every control sits at the same height.
  const ys = await Promise.all([tag, accept, add, draft].map(async (l) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; }));
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(6);

  // The tag opens what an AI draft means, with the link to how AI works.
  await tag.click();
  await expect(page.getByRole("link", { name: "How AI works in ToProt" })).toBeVisible();
  await tag.click();

  // Add references holds both ways in: search online, or the library.
  await add.click();
  await expect(page.getByRole("button", { name: "Find papers", pressed: true })).toBeVisible();
  await page.getByRole("button", { name: "My library" }).click();
  await expect(page.getByRole("button", { name: "My library", pressed: true })).toBeVisible();
  await expectHealthyPage(page, errors);
  await add.click();

  // Accept keeps the text and takes the tag away.
  await accept.click();
  await expect(tag).toHaveCount(0);
  await expect(page.getByLabel(/Why this study is needed/)).toHaveValue(DRAFT);
  await expectHealthyPage(page, errors);
});
