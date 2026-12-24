import path from "node:path";
import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A systematic review: import references from a RIS file, screen one in at title/abstract and full text,
// then find it ready on the extraction and risk-of-bias pages.
needsTestDatabase();

const FIRST = "Prevalence of refractive error among school children in Kampala";

test("import, screen, extract and assess a study", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.reviewId}/references`);
  await expectHealthyPage(page, errors);
  await page.getByRole("button", { name: "Import file or Zotero" }).click();
  await page.locator('input[type=file][accept*=".ris"]').setInputFiles(path.join(__dirname, "fixtures", "two-studies.ris"));
  await expect(page.getByText(/2 references ready from two-studies\.ris/)).toBeVisible();
  await page.getByRole("button", { name: /^Import \d+$/ }).click();
  await expect(page.getByText(/Imported \d+ references?/)).toBeVisible();

  await page.goto(`/studies/${seed.reviewId}/screening`);
  await expectHealthyPage(page, errors);
  await page.getByRole("tab", { name: "2. Screening" }).click();
  await page.getByLabel("Show").selectOption("all");
  const record = page.getByRole("listitem").filter({ hasText: FIRST });
  const include = record.getByRole("button", { name: "Include", exact: true });
  if ((await include.getAttribute("aria-pressed")) !== "true") await include.click();
  await expect(include).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("group", { name: "Stage" }).getByRole("button", { name: "Full text" }).click();
  await page.getByLabel("Show").selectOption("all");
  const fullText = record.getByRole("button", { name: "Include in review" });
  if ((await fullText.getAttribute("aria-pressed")) !== "true") await fullText.click();
  await expect(fullText).toHaveAttribute("aria-pressed", "true");

  for (const step of ["extraction", "risk-of-bias"]) {
    await page.goto(`/studies/${seed.reviewId}/${step}`);
    await expectHealthyPage(page, errors);
    await expect(page.getByText("No studies are included at full text yet")).toHaveCount(0);
    await expect(page.getByText(FIRST).first()).toBeVisible();
  }
});
