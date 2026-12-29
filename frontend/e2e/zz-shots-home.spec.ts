import { test, type Page } from "@playwright/test";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// Temporary: product pictures for the homepage. Never fails; problems are logged.
needsTestDatabase();

async function log(name: string, page: Page) {
  await page.waitForTimeout(800);
  const img = await page.screenshot({ type: "jpeg", quality: 88 });
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${name} ${i / 4000} ${b64.slice(i, i + 4000)}`);
}

test("homepage pictures", async ({ page }, info) => {
  test.setTimeout(300_000);
  const seed = readSeed(info.project.name);
  const v = info.project.name;
  const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { console.log(`SHOTERR ${v} ${name} ${(e as Error).message.slice(0, 300)}`); } };

  await step("calc", async () => {
    await page.goto("/tools/sample-size-calculator");
    await log(`calc-top-${v}.jpg`, page);
    await page.getByRole("button", { name: "Calculate", exact: true }).first().click();
    await page.waitForTimeout(2500);
    const res = page.getByText(/required|participants/i).first();
    await res.scrollIntoViewIfNeeded();
    await log(`calc-result-${v}.jpg`, page);
    await page.mouse.wheel(0, 500);
    await log(`calc-result2-${v}.jpg`, page);
  });

  await step("lit", async () => {
    await page.goto("/literature");
    await page.getByRole("tab", { name: "OpenAlex" }).click().catch(() => {});
    await page.locator("#lit-keywords").fill("diabetic retinopathy screening");
    const toggle = page.getByRole("button", { name: /Fields and filters/ });
    if (await toggle.isVisible()) await toggle.click();
    await page.locator("#lit-country").selectOption("eac").catch((e) => console.log(`SHOTERR ${v} country ${String(e).slice(0, 200)}`));
    await page.locator("#lit-from").fill("2018").catch(() => {});
    await page.locator('form[aria-label="Search"]').getByRole("button", { name: /^Search/ }).first().click();
    await page.getByRole("checkbox", { name: /^Select:/ }).first().waitFor({ timeout: 45_000 });
    await log(`lit-after-${v}.jpg`, page);
    await page.getByRole("checkbox", { name: /^Select:/ }).first().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, -120);
    await log(`lit-results-${v}.jpg`, page);
  });

  await step("dashboard", async () => {
    await page.goto("/dashboard");
    await log(`dashboard-${v}.jpg`, page);
  });

  await step("protocol", async () => {
    await page.goto(`/studies/${seed.studyId}/protocol`);
    await log(`protocol-${v}.jpg`, page);
  });

  await step("questionnaire", async () => {
    await page.goto(`/studies/${seed.studyId}/questionnaires`);
    await log(`quest-list-${v}.jpg`, page);
    await page.getByText(seed.questionnaireTitle).first().click();
    await page.waitForTimeout(2500);
    await log(`quest-open-${v}.jpg`, page);
  });

  await step("study", async () => {
    await page.goto(`/studies/${seed.studyId}`);
    await log(`study-${v}.jpg`, page);
  });

  await step("writing", async () => {
    await page.goto(`/studies/${seed.studyId}/writing`);
    await log(`writing-${v}.jpg`, page);
  });

  await step("review", async () => {
    await page.goto(`/studies/${seed.reviewId}`);
    await log(`review-${v}.jpg`, page);
  });
});
