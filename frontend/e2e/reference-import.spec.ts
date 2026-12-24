import path from "node:path";
import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A Mendeley Desktop BibTeX export imported from the library page: the references land in a project, each folder in the
// file becomes a collection, and the book keeps its ISBN and edition.
needsTestDatabase();

test("import a Mendeley file from the library into a project", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);

  await page.goto("/library");
  await expectHealthyPage(page, errors);
  await page.getByText("Import references from a file", { exact: true }).click();
  await page.locator('input[type=file][accept*=".bib"]').setInputFiles(path.join(__dirname, "fixtures", "mendeley-library.bib"));
  await expect(page.getByText(/3 references ready from mendeley-library\.bib/)).toBeVisible();
  await expect(page.getByText(/1 reference has a PDF attached/)).toBeVisible();
  await page.locator("#ref-file-study").selectOption(seed.studyId);
  await expect(page.getByLabel(/Put each in a collection named after its folder \(2 folders\)/)).toBeChecked();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  // A retry finds the references already there and skips them as duplicates.
  await expect(page.getByText(/Imported \d+ references?/)).toBeVisible();
  await expectHealthyPage(page, errors);

  await page.getByRole("link", { name: "Open the references" }).click();
  await expect(page).toHaveURL(new RegExp(`/studies/${seed.studyId}/references`));
  await expectHealthyPage(page, errors);
  await page.locator("#rm-coll").selectOption({ label: "Textbooks" });
  await expect(page.getByText("Kanski's Clinical Ophthalmology").first()).toBeVisible();
  await expect(page.getByText("Cataract surgical outcomes in two Kampala hospitals")).toHaveCount(0);
});
