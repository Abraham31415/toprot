import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";

// A title typed on the Protocol Builder's page by someone signed in waits in the new project form. Nothing is created here.
needsTestDatabase();

test("the title typed on the Protocol Builder's page is in the new project form", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/features/protocol-builder");
  await page.getByLabel("What is your study about?").fill("Anaemia in pregnancy at a district hospital");
  await page.getByRole("button", { name: "Start my protocol" }).click();
  await expect(page).toHaveURL(/\/dashboard\?title=/);
  await expect(page.getByLabel("Project title")).toHaveValue("Anaemia in pregnancy at a district hospital");
  await expectHealthyPage(page, errors);
});
