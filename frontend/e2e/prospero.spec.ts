import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A systematic review's Outputs page lists the protocol's answers to the PROSPERO form, each with its own Copy button.
needsTestDatabase();

test("PROSPERO answers sit on a review's Outputs page and fit the screen", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.reviewId}/outputs`);
  await expectHealthyPage(page, errors);
  const section = page.getByRole("region", { name: "PROSPERO registration" });
  await expect(section).toBeVisible();
  const copy = section.getByRole("button", { name: "Copy Review title" });
  await expect(copy).toBeVisible();
  await expect(section.getByText("Spectacle compliance in children").first()).toBeVisible();
  const box = await copy.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});
