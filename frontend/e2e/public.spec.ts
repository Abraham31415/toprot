import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";

// Pages anyone can open. These need no test database.
test.use({ storageState: { cookies: [], origins: [] } });

const PAGES = ["/", "/features", "/features/protocol-builder", "/features/data-studio", "/features/dissertation-builder", "/features/manuscript-builder", "/how-it-works", "/pricing", "/about", "/resources", "/tools", "/tools/questionnaire-builder", "/contact", "/privacy", "/terms", "/login", "/register", "/forgot-password"];

for (const path of PAGES) {
  test(`public page ${path} renders and fits the screen`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status(), `HTTP status of ${path}`).toBeLessThan(400);
    await expectHealthyPage(page, errors);
  });
}

test("the Questionnaire Builder's page has the builder first and leads on to what comes next", async ({ page }) => {
  await page.goto("/tools/questionnaire-builder");
  const next = page.getByRole("heading", { name: "After the questions are written" });
  const [builder, after] = [await page.getByRole("form", { name: "Questionnaire Builder inputs" }).boundingBox(), await next.boundingBox()];
  expect(after!.y).toBeGreaterThan(builder!.y + builder!.height);
  await page.getByRole("link", { name: "See how it works" }).click();
  await expect(next).toBeInViewport();
});

test("a signed-out visitor opening the dashboard is sent to log in and back", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});
