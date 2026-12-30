import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";

// "Start from a question" in the Literature Explorer: the panel opens, shows the most it can cost, and fits the screen. The test
// job has no AI key, so building stops with the usual "AI is unavailable" message and nothing is charged.
needsTestDatabase();

test("a plain question opens the question search with its cost", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/literature");
  await page.getByRole("button", { name: "Start from a question" }).click();
  const box = page.getByLabel("Your research question");
  await expect(box).toBeVisible();
  await box.fill("How common is diabetic retinopathy among adults with type 2 diabetes in Uganda?");
  await expect(page.getByText(/^Up to [\d,]+ credits$/)).toBeVisible();
  await page.getByRole("button", { name: "Build search" }).click();
  // Next.js keeps its own empty alert for page changes, so the panel's alert is found inside the panel.
  await expect(page.getByRole("region", { name: "Start from a question" }).getByRole("alert")).toContainText(/temporarily unavailable|not configured/i);
  await expectHealthyPage(page, errors);
  // The PubMed tab offers it too; single databases other than PubMed do not.
  await page.getByRole("tab", { name: "OpenAlex" }).click();
  await expect(page.getByRole("button", { name: "Start from a question" })).toHaveCount(0);
  await expect(page.getByLabel("Your research question")).toHaveCount(0);
});

// What the search does and where it fits in a study is for visitors.
test("someone signed in gets the search alone", async ({ page }) => {
  await page.goto("/literature");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Where this fits in your study" })).toHaveCount(0);
});
