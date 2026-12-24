import { test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed, type Seed } from "./helpers/seed";

// Every main signed-in screen opens without an error, shows its heading and fits the screen.
// Billing is only opened: nothing here starts a payment.
needsTestDatabase();

const ACCOUNT_PAGES = ["/dashboard", "/dashboard/trash", "/library", "/literature", "/writing", "/data-studio", "/collect", "/citations",
  "/calculator", "/tools", "/billing", "/ai-usage", "/account", "/notifications", "/teams", "/shared"];
const STUDY_PAGES = ["", "/protocol", "/context", "/calculations", "/checklists", "/consistency", "/milestones", "/questionnaires", "/data",
  "/references", "/evidence", "/documents", "/outputs", "/package", "/writing", "/discussion", "/deviations"];
const REVIEW_PAGES = ["", "/protocol", "/references", "/screening", "/extraction", "/risk-of-bias", "/review", "/writing"];

const pages = (s: Seed) => [
  ...ACCOUNT_PAGES,
  ...STUDY_PAGES.map((p) => `/studies/${s.studyId}${p}`),
  ...REVIEW_PAGES.map((p) => `/studies/${s.reviewId}${p}`),
];

// Names only, so the list is the same before the seed file exists.
const NAMES = [...ACCOUNT_PAGES, ...STUDY_PAGES.map((p) => `study${p || " overview"}`), ...REVIEW_PAGES.map((p) => `review${p || " overview"}`)];

NAMES.forEach((name, i) => {
  test(`signed-in page: ${name}`, async ({ page }, info) => {
    const path = pages(readSeed(info.project.name))[i];
    const errors = watchErrors(page);
    await page.goto(path);
    await expectHealthyPage(page, errors);
  });
});
