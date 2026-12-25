import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// The protocol builder: save a section, build the protocol document, and download it as Word.
needsTestDatabase();

test("edit the protocol, build the document and export it to Word", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.studyId}/protocol`);
  await expectHealthyPage(page, errors);

  // Study identity is the section that opens first.
  await expect(page.getByRole("heading", { name: "Study identity" })).toBeVisible();
  await page.getByLabel("Short title", { exact: true }).fill("School RE survey");
  // The section's own save button comes first (Study sites below it has another).
  await page.getByRole("button", { name: /^Save (section|now)$/ }).first().click();
  await expect(page.getByRole("status").filter({ hasText: /All changes saved/ }).first()).toBeVisible();

  // The protocol document is the last step on the section row, after Ethics. A retry finds it already built, and opens it instead.
  await page.getByRole("button", { name: /Protocol document/ }).click();
  const open = page.getByRole("link", { name: /^Open / });
  const build = page.getByRole("button", { name: "Build my protocol document" });
  await expect(open.or(build).first()).toBeVisible();
  if (await build.isVisible()) await build.click();
  else await open.first().click();
  await expect(page).toHaveURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expectHealthyPage(page, errors);

  // The citation style loads after the editor opens; until it has, Word export asks you to wait. So try again until the file comes.
  let fileName = "";
  await expect(async () => {
    const download = page.waitForEvent("download", { timeout: 5_000 });
    await page.getByRole("button", { name: "Word (.docx)" }).click();
    fileName = (await download).suggestedFilename();
  }).toPass({ timeout: 45_000 });
  expect(fileName).toMatch(/\.docx$/);
});
