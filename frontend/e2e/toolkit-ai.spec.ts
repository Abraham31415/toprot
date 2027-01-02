import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { hasTestDatabase, NO_DATABASE_REASON, TEST_PASSWORD } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// AI on the Research Toolkit: "Ask AI which tool fits" under the search, and "Explain in plain words" / "Write sample size paragraph"
// under a result. Visitors are invited to sign in; the calculators keep working without AI. The test job has no AI key, so a signed-in
// request stops with the "not configured" message and nothing is charged.

const QUESTION = "compare retinopathy prevalence between two clinics";

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a study question in the search offers AI, which asks a visitor to sign in", async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto("/tools");
    await page.getByRole("searchbox", { name: "Search research tools" }).fill("odds ratio");
    await expect(page.getByRole("button", { name: "Ask AI which tool fits" })).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search research tools" }).fill(QUESTION);
    await page.getByRole("button", { name: "Ask AI which tool fits" }).click();
    // Signing in opens over the page, not on another one.
    const panel = page.getByRole("dialog", { name: "Sign in to continue" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page).toHaveURL(/\/tools/);
    await page.screenshot({ path: info.outputPath("tools-ai-signed-out.png") });
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: "Sign in or create a free account" })).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Search research tools" })).toHaveValue(QUESTION);
    await expectHealthyPage(page, errors);
  });

  test("a sample size result offers an explanation and a paragraph, behind a free sign-in", async ({ page }, info) => {
    await page.goto("/tools/sample-size-two-proportions");
    await page.getByRole("button", { name: "Calculate" }).click();
    await expect(page.getByRole("button", { name: "Write sample size paragraph" })).toBeVisible();
    await page.getByRole("button", { name: "Explain in plain words" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in to continue" })).toBeVisible();
    await page.getByRole("dialog", { name: "Sign in to continue" }).getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("dialog", { name: "Create a free account" }).getByLabel("Full name")).toBeVisible();
    await page.screenshot({ path: info.outputPath("result-ai-sign-up-panel.png") });
    await page.keyboard.press("Escape");
    await expect(page.getByText(/to use AI on your result/)).toBeVisible();
    await page.getByRole("button", { name: "Explain in plain words" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("result-ai-signed-out.png") });
  });

  test("a result that is not a sample size gets the explanation only", async ({ page }) => {
    await page.goto("/tools/odds-ratio-calculator");
    await page.getByRole("button", { name: "Calculate" }).click();
    await expect(page.getByRole("button", { name: "Explain in plain words" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Write sample size paragraph" })).toHaveCount(0);
  });
});

test.describe("signed in", () => {
  test.skip(!hasTestDatabase, NO_DATABASE_REASON);

  test("asking AI reaches the server and says plainly when AI is not set up", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/tools");
    await page.getByRole("searchbox", { name: "Search research tools" }).fill(QUESTION);
    await page.getByRole("button", { name: "Ask AI which tool fits" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /not configured|unavailable|switched off/i })).toBeVisible();
    await expectHealthyPage(page, errors);
  });

  test("a calculator opened from an AI pick says which inputs AI filled", async ({ page }, info) => {
    await page.goto("/tools");
    await page.evaluate(() => {
      window.localStorage.setItem("toprot:tool-draft:sample-size-two-proportions", JSON.stringify({ v: 1, values: { p1: "0.3", p2: "0.25", conf: "0.95", power: "0.8", ratio: "1", nonresponse: "0" } }));
      window.sessionStorage.setItem("toprot:tool-ai-prefill:sample-size-two-proportions", JSON.stringify({ reason: "Two groups, yes/no outcome.", filled: [{ id: "p1", label: "Proportion in group 1", value: "0.3" }], missing: ["the proportion in the second clinic"] }));
    });
    await page.goto("/tools/sample-size-two-proportions");
    await expect(page.getByText("AI filled 1 input from your description. Check it, then press Calculate.")).toBeVisible();
    await expect(page.getByText("Still to decide: the proportion in the second clinic")).toBeVisible();
    await expect(page.getByLabel("Proportion in group 1")).toHaveValue("0.3");
    await page.screenshot({ path: info.outputPath("prefill-note.png") });
    await page.getByRole("button", { name: "Calculate" }).click();
    await expect(page.getByText(/AI filled 1 input/)).toHaveCount(0);
  });
});

test.describe("signing in over the page", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.skip(!hasTestDatabase, NO_DATABASE_REASON);

  test("the search stays and the AI request carries on once signed in", async ({ page }, info) => {
    const seed = readSeed(info.project.name);
    await page.goto("/tools");
    await page.getByRole("searchbox", { name: "Search research tools" }).fill(QUESTION);
    await page.getByRole("button", { name: "Ask AI which tool fits" }).click();
    const panel = page.getByRole("dialog", { name: "Sign in to continue" });
    await panel.getByLabel("Email").fill(seed.email);
    await panel.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
    await panel.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(panel).toHaveCount(0);
    // Still on the same page with the same search, and the request went on: the test job has no AI key, so it says AI is not set up.
    await expect(page).toHaveURL(/\/tools/);
    await expect(page.getByRole("searchbox", { name: "Search research tools" })).toHaveValue(QUESTION);
    await expect(page.getByRole("alert").filter({ hasText: /not configured|unavailable|switched off/i })).toBeVisible();
    await page.screenshot({ path: info.outputPath("signed-in-in-place.png") });
  });

  test("Microsoft from the panel keeps the search and comes back to this page", async ({ page, context }) => {
    await page.goto("/tools");
    await page.getByRole("searchbox", { name: "Search research tools" }).fill(QUESTION);
    await page.getByRole("button", { name: "Ask AI which tool fits" }).click();
    // Microsoft itself is never contacted: the test stops at Supabase's redirect, as in microsoft-signin.spec.ts.
    await page.route(/\/auth\/v1\/authorize\?/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Microsoft</title><h1>Microsoft sign-in</h1>" }));
    await page.getByRole("dialog", { name: "Sign in to continue" }).getByRole("button", { name: "Continue with Microsoft" }).click();
    await expect(page.getByRole("heading", { name: "Microsoft sign-in" })).toBeVisible();
    const kept = await page.evaluate(() => JSON.parse(window.localStorage.getItem("tp_resume") ?? "null"));
    expect(kept).toMatchObject({ key: "tool-pick", path: "/tools", data: { q: QUESTION } });
    const back = (await context.cookies()).find((c) => c.name === "tp_next");
    expect(decodeURIComponent(back?.value ?? "")).toMatch(/^\/tools\?.*q=/);
  });

  test("after Google or Microsoft, the page carries on where it was", async ({ page, context }, info) => {
    const seed = readSeed(info.project.name);
    // What the panel keeps before leaving for Google or Microsoft, then the account signed in the way the provider's return would.
    await page.goto("/resources");
    await page.evaluate(() => window.localStorage.setItem("tp_resume", JSON.stringify({ key: "guide-pick", path: "/resources", data: { q: "how many participants do I need for my survey" }, at: Date.now() })));
    const signIn = await context.newPage();
    await signIn.goto("/login");
    await signIn.getByLabel("Email").fill(seed.email);
    await signIn.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
    await signIn.getByRole("button", { name: "Log in" }).click();
    await signIn.waitForURL(/dashboard|onboarding|supervisor/);
    await signIn.close();
    await page.goto("/resources");
    await expect(page.getByRole("searchbox", { name: "Search guides" })).toHaveValue("how many participants do I need for my survey");
    await expect(page.getByRole("alert").filter({ hasText: /not configured|unavailable|switched off/i })).toBeVisible();
  });
});

test.describe("a study question in the search", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("lists the tools that fit it, with AI offered above them", async ({ page }, info) => {
    await page.goto("/tools");
    await page.getByRole("searchbox", { name: "Search research tools" }).fill(QUESTION);
    await expect(page.getByRole("status").filter({ hasText: /tools fit your question/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Two Proportions/ }).first()).toBeVisible();
    await expect(page.getByText(/No tools match/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ask AI which tool fits" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("tools-question-results.png") });
  });
});

test.describe("the opening of the Research Toolkit and Resources pages", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the toolkit opens with the search, as the Literature Explorer does", async ({ page }, info) => {
    await page.goto("/tools");
    await expect(page.getByRole("heading", { level: 1, name: /Research Toolkit/ })).toBeVisible();
    await page.getByRole("button", { name: "compare prevalence between two clinics" }).click();
    await expect(page.getByRole("search").getByRole("button", { name: "Ask AI which tool fits" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /tools fit your question/ })).toBeVisible();
    // Search lifts the best matches to the top, marked, and brings them into view; AI stays a second button beside it.
    await page.getByRole("search").getByRole("button", { name: "Search", exact: true }).click();
    const best = page.getByRole("region", { name: /Best match/ });
    await expect(best).toBeInViewport();
    await expect(best.getByRole("link", { name: /Two Proportions/ }).first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath("after-tools-hero.png") });
  });

  test("the resources page finds guides for a study question and offers AI with them", async ({ page }, info) => {
    await page.goto("/resources");
    await expect(page.getByRole("heading", { level: 1, name: /Research guides/ })).toBeVisible();
    await page.screenshot({ path: info.outputPath("after-resources-hero.png") });
    await page.getByRole("searchbox", { name: "Search guides" }).fill("how many participants do I need for my survey");
    await expect(page.getByRole("status").filter({ hasText: /fits? your question/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /How to calculate sample size/ }).first()).toBeVisible();
    await page.getByRole("searchbox", { name: "Search guides" }).press("Enter");
    const best = page.getByRole("region", { name: /Best match/ });
    await expect(best).toBeInViewport();
    await expect(best.getByRole("link", { name: /How to calculate sample size/ })).toBeVisible();
    await expect(page.getByRole("search").getByRole("button", { name: "Search", exact: true })).toBeVisible();
    await page.getByRole("search").getByRole("button", { name: "Ask AI which guide fits" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in to continue" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("resources-question.png") });
  });
});
