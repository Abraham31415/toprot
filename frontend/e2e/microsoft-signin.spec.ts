import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";

// "Sign in with Microsoft" on the log-in and sign-up pages. The CI Supabase has its Azure provider switched on with a made-up
// client id, so the button shows; pressing it must send the browser to Microsoft's sign-in for any account (the "common" tenant),
// asking for the email and name. Microsoft itself is never contacted: the test stops at Supabase's redirect.
needsTestDatabase();
test.use({ storageState: { cookies: [], origins: [] } });

test("the Microsoft button sits with Google on log-in and sign-up and goes to Microsoft", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/login");
  const button = page.getByRole("button", { name: "Sign in with Microsoft" });
  await expect(button).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expectHealthyPage(page, errors);

  // Supabase's authorize address answers with a redirect to Microsoft. The test reads that redirect and stops there.
  let microsoft: URL | null = null;
  await page.route(/\/auth\/v1\/authorize\?/, async (route) => {
    const res = await route.fetch({ maxRedirects: 0 });
    const location = res.headers()["location"];
    microsoft = location ? new URL(location) : null;
    await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Microsoft</title><h1>Microsoft sign-in</h1>" });
  });
  await button.click();
  await expect(page.getByRole("heading", { name: "Microsoft sign-in" })).toBeVisible();
  const url = microsoft as URL | null;
  expect(url?.host).toBe("login.microsoftonline.com");
  expect(url?.pathname).toBe("/common/oauth2/v2.0/authorize");
  expect(url?.searchParams.get("client_id")).toBe("e2e-test-client");
  expect((url?.searchParams.get("scope") ?? "").split(" ")).toEqual(expect.arrayContaining(["openid", "email", "profile"]));

  await page.goto("/register");
  await expect(page.getByRole("button", { name: "Continue with Microsoft" })).toBeVisible();
});

test("a Microsoft sign-in that was cancelled says so on the log-in page", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&error_description=The+user+cancelled");
  await expect(page).toHaveURL(/\/login\?error=oauth_cancelled/);
  await expect(page.getByText("Sign-in was cancelled.")).toBeVisible();
});
