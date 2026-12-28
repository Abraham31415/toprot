import path from "node:path";
import { test, type Locator } from "@playwright/test";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// Temporary: pictures for a pull request's before and after. Never fails; problems are logged.
needsTestDatabase();

async function log(name: string, el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const img = await el.screenshot({ type: "jpeg", quality: 80 });
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${name} ${i / 4000} ${b64.slice(i, i + 4000)}`);
}

test("pictures", async ({ page }, info) => {
  test.setTimeout(240_000);
  const seed = readSeed(info.project.name);
  const v = info.project.name;
  const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { console.log(`SHOTERR ${name} ${(e as Error).message.slice(0, 300)}`); } };

  await step("references", async () => {
    await page.goto(`/studies/${seed.studyId}/references`);
    await page.getByRole("button", { name: "Import file or Zotero" }).click();
    await page.locator('input[type=file][accept*=".ris"]').setInputFiles(path.join(__dirname, "fixtures", "two-studies.ris"));
    await page.getByRole("button", { name: /^Import \d+$/ }).click();
    await page.getByText(/Imported \d+ references?/).waitFor();
    await page.reload();
    const sel = page.getByRole("button", { name: /Select all shown|Clear selection/ });
    await sel.waitFor();
    const row = page.locator("div.justify-between").filter({ has: sel }).first();
    await log(`reftools-${v}.jpg`, row);
    const exp = page.getByRole("region", { name: "Export" });
    if (await exp.count()) await log(`refexport-${v}.jpg`, exp);
  });

  await step("toolkit", async () => {
    await page.goto("/tools/sample-size-proportion");
    await page.getByRole("button", { name: "Calculate" }).click();
    const copy = page.getByRole("button", { name: /Copy results/ });
    await copy.waitFor();
    await log(`toolkit-${v}.jpg`, copy.locator(".."));
  });
});
