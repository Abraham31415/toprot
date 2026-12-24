import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test as setup } from "@playwright/test";
import { authFile, hasTestDatabase, NO_DATABASE_REASON, runId, SEED_FILE, TEST_PASSWORD, VIEWPORTS } from "./helpers/env";
import { createProject, createResearcher, makePro, saveQuestionnaire, signedInClient, type Seed } from "./helpers/seed";

// One Pro account per screen size (Pro reaches every path tested here, the meta-analysis included), each with a cross-sectional
// study (with a saved questionnaire) and a systematic review. Free accounts are covered by account.spec.ts.
// The accounts sign in through the real login form, and the browser session is kept for the signed-in tests.
setup("make test accounts and sign in", async ({ browser }) => {
  // The signed-in projects read these files, so they always exist; without a test database they hold an empty session.
  mkdirSync("e2e/.auth", { recursive: true });
  for (const v of VIEWPORTS) writeFileSync(authFile(v), JSON.stringify({ cookies: [], origins: [] }));
  writeFileSync(SEED_FILE, "{}");
  setup.skip(!hasTestDatabase, NO_DATABASE_REASON);

  const seeds: Record<string, Seed> = {};
  for (const v of VIEWPORTS) {
    const email = `e2e-${v}-${runId()}@example.test`;
    const userId = await createResearcher(email);
    await makePro(userId);
    const client = await signedInClient(email);
    const studyId = await createProject(client, userId, "Refractive error among school children", "Descriptive cross-sectional study");
    const questionnaireTitle = "School eye survey";
    await saveQuestionnaire(client, studyId, questionnaireTitle);
    const reviewId = await createProject(client, userId, "Spectacle compliance in children", "Systematic review and meta-analysis");
    seeds[v] = { email, userId, studyId, questionnaireTitle, reviewId };

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await context.storageState({ path: authFile(v) });
    await context.close();
  }
  writeFileSync(SEED_FILE, JSON.stringify(seeds, null, 2));
});
