import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// A saved questionnaire is published, answered in the app and by public link, and sent to Data Studio.
needsTestDatabase();

test("questionnaire to responses to Data Studio", async ({ page, browser }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.studyId}/questionnaires`);
  await expectHealthyPage(page, errors);
  const card = page.getByRole("listitem").filter({ hasText: seed.questionnaireTitle });

  const publish = card.getByRole("button", { name: "Publish for entry" });
  if (await publish.count()) await publish.click();
  await expect(card.getByRole("link", { name: "Enter data" })).toBeVisible();

  // One response typed in by the research team.
  await card.getByRole("link", { name: "Enter data" }).click();
  await expectHealthyPage(page, errors);
  // This page is narrow, so the stage bar has little room on a laptop (a phone has a dropdown instead): no name may run into a number.
  if (info.project.name === "laptop") {
    const collisions = await page.getByRole("navigation", { name: "Project stages" }).getByRole("list").evaluate((bar) => {
      const stages = [...bar.querySelectorAll("a")].map((a) => {
        const [number, name] = a.children;
        const words = document.createRange();
        words.selectNodeContents(name);
        return { label: `${number.textContent} ${name.textContent}`, number: number.getBoundingClientRect(), words: [...words.getClientRects()] };
      });
      return stages.flatMap((a) => stages.filter(({ number: n }) => a.words.some((w) => w.left < n.right && w.right > n.left && w.top < n.bottom && w.bottom > n.top)).map((b) => `${a.label} over ${b.label}`));
    });
    expect(collisions).toEqual([]);
  }
  await page.getByLabel("Age in years").fill("11");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("radio", { name: "Yes" }).check();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Save response" }).click();
  await expect(page.getByText(/Saved as record \d+/)).toBeVisible();

  // One response from a respondent with the public link and no account.
  await page.goto(`/studies/${seed.studyId}/questionnaires`);
  await card.getByText(/Public link \((on|off)\)/).click();
  const linkBox = card.getByLabel("Public link");
  if (!(await linkBox.count())) {
    await card.getByLabel("Consent screen").fill("This is a test survey. Taking part is voluntary.");
    await card.getByRole("button", { name: "Turn on public link" }).click();
  }
  await expect(linkBox).toHaveValue(/\/f\//);
  const link = await linkBox.inputValue();

  const respondent = await browser.newContext({ storageState: { cookies: [], origins: [] }, ...(info.project.use.viewport ? { viewport: info.project.use.viewport } : {}) });
  const survey = await respondent.newPage();
  await survey.goto(link);
  await survey.getByRole("button", { name: "I agree to take part" }).click();
  await survey.getByLabel("Age in years").fill("9");
  await survey.getByRole("button", { name: "Next" }).click();
  await survey.getByRole("radio", { name: "No" }).check();
  await survey.getByRole("button", { name: "Next" }).click();
  await survey.getByRole("button", { name: "Send answers" }).click();
  await expect(survey.getByText("Thank you. Your answers were sent.")).toBeVisible();
  await respondent.close();

  // Both are counted (a retry adds more), listed on the responses page, and become a dataset.
  await page.goto(`/studies/${seed.studyId}/questionnaires`);
  await expect(card).toContainText(/· ([2-9]|\d{2,}) responses/);
  // Responses and Send to Data Studio sit under More.
  await card.getByRole("button", { name: "More" }).click();
  await card.getByRole("link", { name: "Responses" }).click();
  await expectHealthyPage(page, errors);

  await page.goto(`/studies/${seed.studyId}/questionnaires`);
  await card.getByRole("button", { name: "More" }).click();
  await card.getByRole("button", { name: /Send to Data Studio|Update dataset/ }).click();
  await expect(card.getByRole("link", { name: "Open the dataset" })).toBeVisible({ timeout: 30_000 });
  await card.getByRole("link", { name: "Open the dataset" }).click();
  await expect(page).toHaveURL(/\/data\/[0-9a-f-]{36}/);
  await expectHealthyPage(page, errors, { heading: false });
  await expect(page.getByText(/\d+ rows × \d+ variables/)).toBeVisible();
});
