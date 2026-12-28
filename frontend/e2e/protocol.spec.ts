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
  await page.getByLabel("Principal investigator", { exact: true }).fill("Dr. Test Investigator");
  // The section's own save button comes first (Study sites below it has another).
  await page.getByRole("button", { name: /^Save (section|now)$/ }).first().click();
  await expect(page.getByRole("status").filter({ hasText: /All changes saved/ }).first()).toBeVisible();

  // The live preview beside the sections shows the protocol from step 1, and each heading opens the section that writes it.
  const preview = page.getByRole("article", { name: "Protocol preview" });
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await preview.getByRole("button", { name: "Ethical considerations" }).click();
  await expect(page.getByRole("heading", { name: "Ethical considerations", level: 2 })).toBeVisible();
  await expectHealthyPage(page, errors);

  // The protocol document is the last step on the section row, after Ethics. Its front matter and appendices open in place and fit
  // the screen with their rows open.
  await page.getByRole("button", { name: /Protocol document/ }).click();
  await expect(page.getByRole("heading", { name: "Protocol document" })).toBeVisible();
  await page.getByText("Title page", { exact: true }).click();
  await page.getByLabel("Registration number").fill("2025/HD07/12345U");
  await page.getByRole("button", { name: "+ Add supervisor" }).click();
  await page.getByLabel("Supervisor 1 name").fill("Dr. Test Supervisor");
  await page.getByText("Study budget", { exact: true }).click();
  await page.getByRole("button", { name: "+ Add budget line" }).click();
  await page.getByLabel("Budget line 1 item").fill("Transport refund");
  await page.getByLabel("Budget line 1 quantity").fill("10");
  await page.getByLabel("Budget line 1 unit cost").fill("5000");
  await expect(page.getByText(/Total\s+50,000/)).toBeVisible();
  await page.getByText("Work plan and timeline", { exact: true }).click();
  await page.getByRole("button", { name: "+ Add activity" }).click();
  await expectHealthyPage(page, errors);
  // A retry finds the document already built, and opens it instead.
  const open = page.getByRole("link", { name: /^Open / });
  const build = page.getByRole("button", { name: "Build my protocol document" });
  await expect(open.or(build).first()).toBeVisible();
  if (await build.isVisible()) await build.click();
  else await open.first().click();
  await expect(page).toHaveURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expectHealthyPage(page, errors);

  // The citation style loads after the editor opens; until it has, Word export asks you to wait. So try again until the file comes.
  let fileName = "";
  // Word and PDF sit under Export.
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(async () => {
    const download = page.waitForEvent("download", { timeout: 5_000 });
    await page.getByRole("button", { name: "Word (.docx)" }).click();
    fileName = (await download).suggestedFilename();
  }).toPass({ timeout: 45_000 });
  expect(fileName).toMatch(/\.docx$/);
});
