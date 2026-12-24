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

  // The protocol document is built from the Ethics section. A retry finds it already built, and opens it instead.
  await page.getByRole("button", { name: /^Ethics/ }).click();
  const open = page.getByRole("link", { name: /^Open / });
  const build = page.getByRole("button", { name: "Build my protocol document" });
  await expect(open.or(build).first()).toBeVisible();
  if (await build.isVisible()) await build.click();
  else await open.first().click();
  await expect(page).toHaveURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expectHealthyPage(page, errors);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Word (.docx)" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.docx$/);
});
