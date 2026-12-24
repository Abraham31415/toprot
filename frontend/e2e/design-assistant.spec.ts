import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A design picker links to the Study Design Assistant, which hands its design back pre-selected. Nothing is saved until confirmed.
needsTestDatabase();

test("the protocol's design field links to the assistant and is offered its design back", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.studyId}/protocol`);
  await expectHealthyPage(page, errors);

  await page.getByRole("link", { name: "Not sure? Get help choosing" }).click();
  await expect(page).toHaveURL(/\/tools\/study-design-assistant\?return=/);
  await expectHealthyPage(page, errors);
  await page.getByRole("button", { name: "Build", exact: true }).click();
  await page.getByRole("link", { name: "Use this design" }).click();

  await expect(page).toHaveURL(new RegExp(`/studies/${seed.studyId}/protocol\\?design=`));
  const offer = page.getByRole("status").filter({ hasText: "The Study Design Assistant suggests" });
  await expect(offer).toBeVisible();
  await expectHealthyPage(page, errors);
  // Keep the seed project's design as it is for the other tests.
  await offer.getByRole("button", { name: "Keep mine" }).click();
  await expect(offer).toHaveCount(0);
  await expect(page).not.toHaveURL(/design=/);
  expect(errors).toEqual([]);
});

test("a new project form opens with the assistant's design selected", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/dashboard?design=Case-control%20study");
  await expectHealthyPage(page, errors);
  await expect(page.getByLabel("Study design")).toHaveValue("Case-control study");
  await expect(page.getByText("Suggested by the Study Design Assistant.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Not sure? Get help choosing" })).toHaveAttribute("href", "/tools/study-design-assistant?return=%2Fdashboard");
  expect(errors).toEqual([]);
});
