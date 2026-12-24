import path from "node:path";
import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A systematic review: import references from a RIS file, screen one in at title/abstract and full text,
// extract its counts with the prevalence form, send them to Data Studio, and find it on the risk-of-bias page.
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

  // Extraction: a prevalence form, the study's counts, then a dataset for the meta-analysis in Data Studio.
  await page.goto(`/studies/${seed.reviewId}/extraction`);
  await expectHealthyPage(page, errors);
  await page.getByRole("tab", { name: /^1\. Form/ }).click();
  if (await page.getByRole("tab", { name: /^1\. Form \(0 fields\)/ }).count()) {
    await page.getByLabel("Template").selectOption("prevalence");
    await page.getByRole("button", { name: "Add its fields" }).click();
    await page.getByRole("button", { name: "Save form" }).click();
    await expect(page.getByText("Form saved.")).toBeVisible();
  }
  await page.getByRole("tab", { name: /^2\. Included studies/ }).click();
  const study = page.getByRole("listitem").filter({ hasText: FIRST });
  await study.getByRole("button", { name: /^(Extract|Edit)$/ }).click();
  await study.getByLabel("Cases", { exact: true }).fill("120");
  await study.getByLabel("Participants examined", { exact: true }).fill("1200");
  await study.getByRole("button", { name: "Save", exact: true }).click();
  await expect(study.getByText("Saved.")).toBeVisible();
  await page.getByRole("button", { name: "Send to Data Studio" }).click();
  await page.getByRole("link", { name: /^Open (in Data Studio|the dataset)$/ }).first().click();
  await expect(page).toHaveURL(/\/data\/[0-9a-f-]{36}/);
  await expectHealthyPage(page, errors);

  // Risk of bias lists the included study (by first author and year).
  await page.goto(`/studies/${seed.reviewId}/risk-of-bias`);
  await expectHealthyPage(page, errors);
  await expect(page.getByText("No studies are included at full text yet")).toHaveCount(0);
  await expect(page.getByText(/Okello/).first()).toBeVisible();
});
