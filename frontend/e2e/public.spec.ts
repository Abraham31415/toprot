import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";

// Pages anyone can open. These need no test database.
test.use({ storageState: { cookies: [], origins: [] } });

const PAGES = ["/", "/features", "/features/protocol-builder", "/features/data-studio", "/features/dissertation-builder", "/features/manuscript-builder", "/how-it-works", "/pricing", "/about", "/resources", "/tools", "/contact", "/privacy", "/terms", "/login", "/register", "/forgot-password"];

for (const path of PAGES) {
  test(`public page ${path} renders and fits the screen`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status(), `HTTP status of ${path}`).toBeLessThan(400);
    await expectHealthyPage(page, errors);
  });
}

test("a signed-out visitor opening the dashboard is sent to log in and back", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});
