import { expect, test } from "@playwright/test";

// Notes such as "No account needed" and "No payment details needed" live on the Terms page only, not on the pages people work on.
test.use({ storageState: { cookies: [], origins: [] } });

const LINES = /no account needed|need no account|without an account|no payment details needed|no card needed/i;

// Each page, and the text near where such a line used to stand (for the picture kept with the test's output).
const PAGES: [string, string, string][] = [
  ["/", "home-try-now", "Try it now"],
  ["/", "home-calculators", "Research calculators you can cite"],
  ["/features", "features", "Start with your idea."],
  ["/features/manuscript-builder", "manuscript-builder", "see how it connects"],
  ["/tools", "tools", "Research Toolkit"],
  ["/calculator", "calculator", "Sample size calculator"],
  ["/pricing", "pricing", "Free to start. Upgrade when"],
  ["/register", "register", "Create your account"],
];

for (const [path, name, near] of PAGES) {
  test(`${name}: no account or payment notes on ${path}`, async ({ page }, info) => {
    await page.goto(path);
    await expect(page.locator("main").first()).not.toContainText(LINES);
    await page.getByText(near).first().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -200));
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  });
}

test("the Terms page says once that calculators need no account and the Free plan no payment details", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.getByText("The research calculators are free and work without an account.")).toBeVisible();
  await expect(page.getByText(/The Free plan needs no payment details/)).toBeVisible();
});
