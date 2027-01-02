import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A systematic review of prevalence: import references from a RIS file, screen both studies in, extract their counts
// with the prevalence form, send them to Data Studio and pool them, then find them on the risk-of-bias page.
needsTestDatabase();

const STUDIES = [
  { title: "Prevalence of refractive error among school children in Kampala", author: "Okello", cases: "120", total: "1200" },
  { title: "Spectacle compliance after school eye screening in rural Uganda", author: "Namata", cases: "45", total: "300" },
];

/** Presses a decision button unless it is already pressed (a retry finds earlier decisions). */
async function press(page: Page, title: string, name: string) {
  // Matched by the title itself: once both are included, each record's Study choice names the other one.
  const button = page.getByRole("listitem").filter({ has: page.getByText(title, { exact: true }) }).getByRole("button", { name, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  // The button shows pressed at once and stays disabled until the decision is saved; leaving the page before then can drop the save.
  await expect(button).toBeEnabled();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

test("import, screen, extract, pool and assess", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.reviewId}/references`);
  await expectHealthyPage(page, errors);
  await page.getByRole("button", { name: "Import file or Zotero" }).click();
  await page.locator('input[type=file][accept*=".ris"]').setInputFiles(path.join(__dirname, "fixtures", "two-studies.ris"));
  await expect(page.getByText(/2 references ready from two-studies\.ris/)).toBeVisible();
  await page.getByRole("button", { name: /^Import \d+$/ }).click();
  await expect(page.getByText(/Imported \d+ references?/)).toBeVisible();

  // Screening: both in at title and abstract, then at full text.
  await page.goto(`/studies/${seed.reviewId}/screening`);
  await expectHealthyPage(page, errors);
  await page.getByRole("tab", { name: "2. Screening" }).click();
  await page.getByLabel("Show").selectOption("all");
  for (const s of STUDIES) await press(page, s.title, "Include");
  await page.getByRole("group", { name: "Stage" }).getByRole("button", { name: "Full text" }).click();
  await page.getByLabel("Show").selectOption("all");
  for (const s of STUDIES) await press(page, s.title, "Include in review");

  // Extraction: the prevalence form, each study's counts, then a dataset in Data Studio.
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
  for (const s of STUDIES) {
    const study = page.getByRole("listitem").filter({ hasText: s.title });
    await study.getByRole("button", { name: /^(Extract|Edit)$/ }).click();
    await study.getByLabel("Cases", { exact: true }).fill(s.cases);
    await study.getByLabel("Participants examined", { exact: true }).fill(s.total);
    await study.getByRole("button", { name: "Save", exact: true }).click();
    await expect(study.getByText("Saved.")).toBeVisible();
    const close = study.getByRole("button", { name: "Close", exact: true });
    if (await close.isVisible()) await close.click();
  }
  await page.getByRole("button", { name: "Send to Data Studio" }).click();
  await page.getByRole("link", { name: /^Open (in Data Studio|the dataset)$/ }).first().click();
  await expect(page).toHaveURL(/\/data\/[0-9a-f-]{36}/);
  await expectHealthyPage(page, errors, { heading: false });
  await expect(page.getByText(/Okello 2021/).first()).toBeVisible();

  // Meta-analysis of prevalence (logit scale, random effects).
  await page.getByRole("button", { name: "Statistical Laboratory" }).click();
  const methods = page.getByLabel("All methods");
  if (await methods.isVisible()) await methods.selectOption("meta_analysis");
  else await page.getByRole("navigation", { name: "Statistical methods" }).getByRole("button", { name: "Meta-analysis" }).click();
  // Each field's name starts with its label (then the choice shown), so the labels are matched from the start.
  await page.getByLabel(/^Study label/).selectOption("study");
  await page.getByLabel(/^Study data/).selectOption("proportion");
  await page.getByLabel(/^Effect measure/).selectOption("PLO");
  await page.getByLabel(/^Cases/).selectOption("cases");
  await page.getByLabel(/^Total examined/).selectOption("total");
  // Pressed from the keyboard: at phone width the button sits in a bar pinned to the bottom of the screen, and a tap there can land
  // on the form fields behind it instead (seen in CI; worth checking on a real phone).
  await page.getByRole("button", { name: "Run analysis" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /Meta-analysis of 2 studies/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /^Pooled estimate/ })).toBeVisible();
  // The result opens in the results panel with the forest plot first; Enlarge shows the plot over the whole screen, and it can be minimised.
  const runPanel = page.getByRole("dialog", { name: "Results panel" });
  await expect(runPanel.getByRole("img").first()).toBeVisible();
  await runPanel.getByRole("button", { name: /^Enlarge Forest plot|^Enlarge / }).first().click();
  const figure = page.getByRole("dialog", { name: "Figure" });
  await expect(figure.getByRole("img")).toBeVisible();
  await info.attach("meta-figure-enlarged", { body: await page.screenshot(), contentType: "image/png" });
  await figure.getByRole("button", { name: "Minimise" }).click();
  await expect(page.getByRole("button", { name: "Show figure" })).toBeVisible();
  await page.getByRole("button", { name: "Show figure" }).click();
  await page.getByRole("dialog", { name: "Figure" }).getByRole("button", { name: "Close figure" }).click();
  await expectHealthyPage(page, errors, { heading: false });

  // Risk of bias lists the included studies (by first author and year).
  await page.goto(`/studies/${seed.reviewId}/risk-of-bias`);
  await expectHealthyPage(page, errors);
  await expect(page.getByText("No studies are included at full text yet")).toHaveCount(0);
  for (const s of STUDIES) await expect(page.getByText(new RegExp(s.author)).first()).toBeVisible();
});

test("ClinicalTrials.gov search sits on the Searches tab and fits the screen", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.reviewId}/screening`);
  await expectHealthyPage(page, errors);
  await page.getByRole("tab", { name: /^1\. Searches/ }).click();
  const form = page.locator("form").filter({ hasText: "Search ClinicalTrials.gov" });
  await expect(form).toBeVisible();
  const search = form.getByRole("button", { name: "Search", exact: true });
  await expect(search).toBeDisabled();
  await form.getByLabel("Condition or disease").fill("glaucoma");
  await form.getByLabel("Intervention or treatment").fill("latanoprost");
  await expect(search).toBeEnabled();
  // Nothing on the form runs wider than the screen, on a phone included.
  const box = await form.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});
