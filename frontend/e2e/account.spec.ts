import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase, runId, TEST_PASSWORD } from "./helpers/env";
import { createResearcher } from "./helpers/seed";

// Signing up, logging in and starting projects, each with a brand-new account.
needsTestDatabase();
test.use({ storageState: { cookies: [], origins: [] } });

test("sign up with the form", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("New Researcher");
  await page.getByLabel("Email").fill(`e2e-signup-${runId()}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /Create .* account/ }).click();
  await expect(page).toHaveURL(/\/register\/check-email/);
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
});

test("a wrong password shows an error and stays on the login page", async ({ page }) => {
  const email = `e2e-wrong-${runId()}@example.test`;
  await createResearcher(email);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  // The form's own error line (Next.js also keeps an empty role="alert" announcer on every page).
  await expect(page.locator("form p[role=alert]")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("log in, then start a cross-sectional study and a systematic review", async ({ page }) => {
  const errors = watchErrors(page);
  const email = `e2e-new-${runId()}@example.test`;
  await createResearcher(email);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expectHealthyPage(page, errors);

  await page.getByRole("button", { name: "Create first project" }).click();
  await page.getByLabel("Project title").fill("Visual impairment among adults over 50");
  await page.getByLabel("Study design").selectOption("Analytical cross-sectional study");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/studies\/[0-9a-f-]{36}\//);
  await expectHealthyPage(page, errors);

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "New research project" }).click();
  await page.getByLabel("Project title").fill("Trachoma prevalence: a systematic review");
  await page.getByLabel("Study design").selectOption("Systematic review and meta-analysis");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/studies\/[0-9a-f-]{36}\//);
  await expectHealthyPage(page, errors);

  await page.goto("/dashboard");
  await expect(page.getByText("Visual impairment among adults over 50").first()).toBeVisible();
  await expect(page.getByText("Trachoma prevalence: a systematic review").first()).toBeVisible();
});
