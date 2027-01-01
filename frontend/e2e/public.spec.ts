import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";

// Pages anyone can open. These need no test database.
test.use({ storageState: { cookies: [], origins: [] } });

const PAGES = ["/", "/features", "/features/protocol-builder", "/features/data-studio", "/features/dissertation-builder", "/features/manuscript-builder", "/features/ai-assistant", "/how-it-works", "/pricing", "/about", "/resources", "/tools", "/tools/questionnaire-builder", "/literature", "/contact", "/privacy", "/terms", "/login", "/register", "/forgot-password"];

for (const path of PAGES) {
  test(`public page ${path} renders and fits the screen`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status(), `HTTP status of ${path}`).toBeLessThan(400);
    await expectHealthyPage(page, errors);
  });
}

test("the homepage's first screen holds the headline, the main button, the search box and the start of the study", async ({ page }) => {
  await page.goto("/");
  const top = page.getByRole("region", { name: /^Enter your study once/ }), screen = page.viewportSize()!.height;
  for (const part of [top.getByRole("heading", { level: 1 }), top.getByRole("link", { name: "Start a free project" }), top.getByRole("button", { name: "Search", exact: true })]) {
    const box = (await part.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(screen);
  }
  expect((await top.getByRole("group", { name: "One study, carried from page to page" }).boundingBox())!.y).toBeLessThan(screen);
});

test("the homepage's search opens the Literature page on the visitor's own topic", async ({ page }) => {
  // Only the address matters here, so the page it opens is left out and no database is asked.
  await page.route("**/literature?**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Literature</title>" }));
  await page.goto("/");
  await page.getByLabel("What are you studying?").fill("anaemia in pregnancy");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL("/literature?source=all&keywords=anaemia+in+pregnancy");
});

test("a question typed on the assistant's page is kept through to sign-up and log in", async ({ page }) => {
  await page.goto("/features/ai-assistant");
  const box = page.getByLabel("Your research question"), example = page.getByRole("list", { name: "Example questions" }).getByRole("button").first();
  const question = (await example.textContent())!;
  await example.click();
  await expect(box).toHaveValue(question);
  await page.getByRole("button", { name: "Search and answer" }).click();
  await expect(page).toHaveURL(/\/register\?next=/);
  const next = new URL(page.url()).searchParams.get("next")!;
  expect(new URL(next, "https://x.test").searchParams.get("ask")).toBe(question);
  await expect(page.getByText("Your question will be waiting for you.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in" }).last()).toHaveAttribute("href", `/login?next=${encodeURIComponent(next)}`);
});

test("a study title typed on the Protocol Builder's page is kept through to sign-up", async ({ page }) => {
  await page.goto("/features/protocol-builder");
  const box = page.getByLabel("What is your study about?"), example = page.getByRole("list", { name: "Example studies" }).getByRole("button").first();
  const title = (await example.textContent())!;
  await example.click();
  await expect(box).toHaveValue(title);
  await page.getByRole("button", { name: "Start my protocol" }).click();
  await expect(page).toHaveURL(/\/register\?next=/);
  const next = new URL(page.url()).searchParams.get("next")!;
  expect(new URL(next, "https://x.test").searchParams.get("title")).toBe(title);
  await expect(page.getByText("Your study title will be waiting for you.")).toBeVisible();
});

test("the Literature page opens on one search box, with the filters folded", async ({ page }) => {
  await page.goto("/literature");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Find the literature");
  await expect(page.getByRole("list", { name: "Example searches" }).getByRole("button").first()).toBeVisible();
  await expect(page.getByLabel("Author", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "More filters" }).click();
  await expect(page.getByLabel("Author", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "PubMed" })).toBeVisible();
  await expectHealthyPage(page, watchErrors(page));
});

test("the homepage works out a sample size, and the calculator opens with the same values", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Find papers", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Sample size", exact: true })).toBeFocused();
  const pane = page.getByRole("tabpanel", { name: "Sample size", exact: true });
  await expect(pane).toContainText("385");
  await pane.getByRole("slider", { name: /^Margin of error/ }).press("End");
  await expect(pane).toContainText("97");
  await pane.getByRole("link", { name: "See every step" }).click();
  await expect(page).toHaveURL(/\/tools\/sample-size-calculator/);
  await expect(page.locator('input[value="0.1"]').first()).toBeVisible();
});

test("the homepage shows what a protocol asks for the visitor's design", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Protocol", exact: true }).click();
  const pane = page.getByRole("tabpanel", { name: "Protocol", exact: true });
  await pane.getByLabel("What kind of study is it?").selectOption("Randomised trial");
  await expect(pane).toContainText("12 questions for this design");
  await pane.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/register\?next=%2Fdashboard%3Fdesign%3DRandomised/);
  // Coming back, the chosen design and the questions beside it still belong together.
  await page.goBack();
  await page.getByRole("tab", { name: "Protocol", exact: true }).click();
  await expect(pane.getByLabel("What kind of study is it?").locator("option:checked")).toHaveText("Cross-sectional study");
  await expect(pane).toContainText("4 questions for this design");
});

const STUDY = "One study, carried from page to page";

test("another part of the protocol brings its own chart, tables and text", async ({ page }) => {
  await page.goto("/");
  const study = page.getByRole("group", { name: STUDY }), before = (await study.boundingBox())!.height;
  const shows = async (parts: Record<string, RegExp>) => { for (const [name, said] of Object.entries(parts)) await expect(study.getByRole("img", { name: new RegExp(`^${name}, .*${said.source}`) })).toBeVisible(); };
  await study.getByRole("button", { name: /objective 3/i }).click();
  await expect(study.locator("p", { hasText: /^To identify factors/ })).toBeVisible();
  await shows({ "Data Studio": /odds ratio 0\.62/, Dissertation: /Table 5\. .*Table 6\. /, Manuscript: /Table 5\. / });
  // From the keyboard: the next part, then the ones after it.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await shows({ "Data Studio": /7 of 7 protocol variables linked/, Dissertation: /Time outdoors/, Manuscript: /STROBE item 7 reported/ });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await shows({ "Data Studio": /3 of 3 planned analyses done/, Dissertation: /with the t-test/, Manuscript: /STROBE item 12 reported/ });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await shows({ "Data Studio": /428 rows/, Dissertation: /recruit 428 participants/, Manuscript: /STROBE item 10 reported/ });
  // The study is there to pick from: nothing can be typed into it.
  await expect(study.locator("input, textarea, select, [contenteditable]")).toHaveCount(0);
  // Every part keeps its place, so nothing below moves.
  expect((await study.boundingBox())!.height).toBeCloseTo(before, 0);
});

test("the study's pages change by themselves, until the visitor stops them", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const study = page.getByRole("group", { name: STUDY }), shown = study.getByRole("button", { pressed: true }), line = shown.locator("span").last();
  // Each part stays for as long as the line under it takes to grow; the test does not wait for it.
  const hurry = () => line.evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
  const first = study.getByText("Frequency tables").first();
  await expect(shown).toHaveText(/objective 1/i);
  await expect(first).toBeVisible();
  // The line waits until the page is ready and the study is in view. Finished before that, nothing would hear it end.
  await study.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect(study).not.toHaveAttribute("data-idle");
  await hurry();
  await expect(shown).toHaveText(/objective 2/i);
  // The first objective's analysis leaves when the second one's turn comes.
  await expect(first).toBeHidden();
  await study.getByRole("button", { name: "Stop the pages from changing" }).click();
  await hurry();
  await expect(study.getByRole("button", { name: "Let the pages change by themselves" })).toBeVisible();
  await expect(shown).toHaveText(/objective 2/i);
});

test("the homepage's stages can be picked, one recording at a time", async ({ page }) => {
  await page.goto("/");
  const stages = page.getByRole("region", { name: "Five stages, each building on the last" });
  await expect(stages.getByRole("button", { name: /Research project/ })).toHaveAttribute("aria-current", "step");
  await stages.getByRole("button", { name: /Dissertation builder/ }).click();
  await expect(stages.getByRole("button", { name: /Dissertation builder/ })).toHaveAttribute("aria-current", "step");
  await expect(stages.getByLabel(/^A dissertation whose findings chapter/)).toBeVisible();
  await expect(stages.getByText("Build your dissertation around your approved protocol and your actual results.")).toBeVisible();
  await expect(stages.getByText("Name the study and choose its design.")).toBeHidden();
});

test("the Questionnaire Builder's page has the builder first and leads on to what comes next", async ({ page }) => {
  await page.goto("/tools/questionnaire-builder");
  const next = page.getByRole("heading", { name: "After the questions are written" });
  const [builder, after] = [await page.getByRole("form", { name: "Questionnaire Builder inputs" }).boundingBox(), await next.boundingBox()];
  expect(after!.y).toBeGreaterThan(builder!.y + builder!.height);
  await page.getByRole("link", { name: "See how it works" }).click();
  await expect(next).toBeInViewport();
});

test("the Literature page has the search first, then what happens to a paper", async ({ page }) => {
  await page.goto("/literature");
  const [search, after] = [await page.getByRole("button", { name: "Search", exact: true }).boundingBox(), await page.getByRole("heading", { name: "One paper, from search to citation" }).boundingBox()];
  expect(after!.y).toBeGreaterThan(search!.y + search!.height);
  await page.getByRole("tab", { name: "Vancouver" }).click();
  await expect(page.getByRole("tabpanel", { name: "Vancouver" })).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "APA" })).toBeHidden();
});

test("a signed-out visitor opening the dashboard is sent to log in and back", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});
