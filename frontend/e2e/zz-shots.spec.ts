import path from "node:path";
import { test, type Locator, type Page } from "@playwright/test";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// Temporary: pictures for a pull request's before and after. Never fails; problems are logged.
needsTestDatabase();

async function log(name: string, el: Locator, page: Page) {
  await el.scrollIntoViewIfNeeded();
  const img = await el.screenshot({ type: "jpeg", quality: 80 });
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${name} ${i / 4000} ${b64.slice(i, i + 4000)}`);
  void page;
}

test("pictures", async ({ page }, info) => {
  test.setTimeout(240_000);
  const seed = readSeed(info.project.name);
  const v = info.project.name;
  const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { console.log(`SHOTERR ${name} ${(e as Error).message.slice(0, 300)}`); } };

  await step("questionnaire", async () => {
    await page.goto(`/studies/${seed.studyId}/questionnaires`);
    const card = page.getByRole("listitem").filter({ hasText: seed.questionnaireTitle });
    await card.waitFor();
    await log(`questionnaire-${v}.jpg`, card, page);
  });

  await step("references", async () => {
    await page.goto(`/studies/${seed.studyId}/references`);
    await page.getByRole("button", { name: "Import file or Zotero" }).click();
    await page.locator('input[type=file][accept*=".ris"]').setInputFiles(path.join(__dirname, "fixtures", "two-studies.ris"));
    await page.getByRole("button", { name: /^Import \d+$/ }).click();
    await page.getByText(/Imported \d+ references?/).waitFor();
    await page.reload();
    const item = page.locator("li").filter({ hasText: "Prevalence of refractive error among school children in Kampala" }).first();
    await item.waitFor();
    await log(`references-${v}.jpg`, item, page);
  });

  await step("writing", async () => {
    await page.goto(`/studies/${seed.studyId}/protocol`);
    await page.getByRole("button", { name: /Protocol document/ }).click();
    const open = page.getByRole("link", { name: /^Open / });
    const build = page.getByRole("button", { name: "Build my protocol document" });
    await open.or(build).first().waitFor();
    const card = page.locator("div").filter({ has: page.getByText("Protocol document", { exact: true }) }).filter({ has: open.or(build) }).last();
    await log(`doccard-${v}.jpg`, card, page);
    if (await build.isVisible()) await build.click(); else await open.first().click();
    await page.waitForURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
    const bar = page.getByRole("toolbar", { name: "Formatting" });
    await bar.waitFor();
    const focus = page.getByRole("button", { name: /Focus mode/ });
    await focus.waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    const a = (await bar.boundingBox())!; const b = (await focus.boundingBox())!;
    const y = a.y - 6; const width = page.viewportSize()!.width;
    const img = await page.screenshot({ type: "jpeg", quality: 80, clip: { x: 0, y, width: Math.min(width, 1000), height: b.y + b.height + 8 - y } });
    const b64 = img.toString("base64");
    for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT writing-${v}.jpg ${i / 4000} ${b64.slice(i, i + 4000)}`);
  });
});
