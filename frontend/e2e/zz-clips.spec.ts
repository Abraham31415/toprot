import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { needsTestDatabase } from "./helpers/env";
import { readSeed, saveQuestionnaire, signedInClient, type Seed } from "./helpers/seed";

// Temporary: screen recordings of the real app with fictional demo data, for the homepage. Never fails; problems are logged.
needsTestDatabase();
test.use({ launchOptions: { slowMo: 140 } });

const OUT = path.join(__dirname, "..", "test-results", "clips");

/** A caption bar pinned to the bottom of the screen, drawn into the page so it is in the recording. */
async function say(page: Page, text: string) {
  await page.evaluate((t) => {
    let el = document.getElementById("demo-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "demo-caption";
      Object.assign(el.style, { position: "fixed", left: "50%", bottom: "18px", transform: "translateX(-50%)", zIndex: "2147483647", maxWidth: "min(92vw, 640px)",
        background: "rgba(20,44,80,0.94)", color: "#fff", font: "600 15px/1.35 Inter, system-ui, sans-serif", padding: "10px 16px", borderRadius: "999px",
        boxShadow: "0 6px 24px rgba(20,44,80,0.25)", textAlign: "center", transition: "opacity .3s", pointerEvents: "none" });
      document.body.appendChild(el);
    }
    el.style.opacity = "0";
    setTimeout(() => { el!.textContent = t; el!.style.opacity = "1"; }, 150);
  }, text);
  await page.waitForTimeout(1100);
}

/** A soft ring around the thing about to be used, so a viewer sees where to look. */
async function mark(el: Locator, ms = 700) {
  await el.scrollIntoViewIfNeeded();
  await el.evaluate((n, ms) => {
    const h = n as HTMLElement; const old = h.style.boxShadow; const oldT = h.style.transition;
    h.style.transition = "box-shadow .25s"; h.style.boxShadow = "0 0 0 4px rgba(37,99,235,.45)";
    setTimeout(() => { h.style.boxShadow = old; h.style.transition = oldT; }, ms + 400);
  }, ms);
  await el.page().waitForTimeout(ms);
}

async function typeIn(el: Locator, text: string) {
  await mark(el, 300);
  await el.fill("");
  await el.pressSequentially(text, { delay: 45 });
}

function demoCsv(): string {
  // Fictional school eye survey: 240 children. A fixed pseudo-random sequence, so every recording shows the same data.
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const rows = ["child_id,age_years,sex,school_type,screen_hours,myopia,uncorrected_va_logmar"];
  for (let i = 1; i <= 240; i++) {
    const urban = r() < 0.5;
    const age = 9 + Math.floor(r() * 7);
    const hours = Math.round((urban ? 3.2 : 1.6) + (r() - 0.5) * 3 * 10) / 10;
    const p = 0.06 + (urban ? 0.12 : 0) + (age - 9) * 0.015 + Math.max(0, hours) * 0.02;
    const my = r() < p;
    const va = Math.max(0, Math.round(((my ? 0.45 : 0.05) + (r() - 0.5) * 0.3) * 100) / 100);
    rows.push([i, age, r() < 0.5 ? "Female" : "Male", urban ? "Urban" : "Rural", Math.max(0, hours), my ? "Yes" : "No", va].join(","));
  }
  return rows.join("\n") + "\n";
}

function dump(tag: string, name: string, buf: Buffer) {
  const b64 = buf.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`${tag} ${name} ${i / 4000} ${b64.slice(i, i + 4000)}`);
}

async function record(browser: Browser, info: TestInfo, name: string, f: (page: Page, seed: Seed) => Promise<void>) {
  const v = info.project.name;
  const use = info.project.use;
  const viewport = use.viewport ?? { width: 1366, height: 768 };
  const context = await browser.newContext({
    viewport, deviceScaleFactor: use.deviceScaleFactor, isMobile: use.isMobile, hasTouch: use.hasTouch, userAgent: use.userAgent,
    storageState: use.storageState as string, recordVideo: { dir: path.join(OUT, "raw"), size: viewport },
  });
  const page = await context.newPage();
  const t0 = Date.now();
  try { await f(page, readSeed(v)); } catch (e) {
    console.log(`CLIPERR ${v} ${name} ${(e as Error).message.slice(0, 400)}`);
    try { dump("SHOT", `err-${name}-${v}.jpg`, await page.screenshot({ type: "jpeg", quality: 70, fullPage: true })); } catch { /* ignore */ }
  }
  await page.waitForTimeout(1200);
  const video = page.video();
  await context.close();
  if (video) {
    const file = path.join(OUT, `${name}-${v}.webm`);
    await video.saveAs(file);
    console.log(`CLIP ${name}-${v} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    dump("VID", `${name}-${v}.webm`, readFileSync(file));
  }
}

test("homepage clips", async ({ browser }, info) => {
  test.setTimeout(900_000);
  mkdirSync(OUT, { recursive: true });
  const phone = info.project.name === "phone";
  const seed = readSeed(info.project.name);
  let studyId = seed.studyId;
  const TITLE = "Myopia among school children in Kampala";
  try {
    const c = await signedInClient(seed.email);
    await c.from("profiles").update({ full_name: "Demo Researcher" }).eq("id", seed.userId);
  } catch (e) { console.log(`CLIPERR rename ${(e as Error).message.slice(0, 200)}`); }

  await record(browser, info, "project", async (page) => {
    await page.goto("/dashboard");
    await say(page, "Start a research project");
    const btn = page.getByRole("button", { name: /New research project|Create first project/ }).first();
    await mark(btn); await btn.click();
    await typeIn(page.getByLabel("Project title"), TITLE);
    await say(page, "Choose the study design. It sets the path");
    const design = page.getByLabel("Study design");
    await mark(design);
    await design.selectOption("Descriptive cross-sectional study");
    const create = page.getByRole("button", { name: "Create project" });
    await mark(create); await create.click();
    await page.waitForURL(/\/studies\/[0-9a-f-]{36}\//, { timeout: 30_000 });
    studyId = page.url().match(/\/studies\/([0-9a-f-]{36})/)![1];
    await say(page, "Your project shows each stage it will go through");
    await page.waitForTimeout(1500);
    await page.mouse.wheel(0, phone ? 600 : 400);
    await page.waitForTimeout(1800);
  });
  try {
    const client = await signedInClient(seed.email);
    await saveQuestionnaire(client, studyId, "School eye survey");
  } catch (e) { console.log(`CLIPERR ${info.project.name} seed-questionnaire ${(e as Error).message.slice(0, 300)}`); }

  await record(browser, info, "calculator", async (page) => {
    await page.goto("/tools/sample-size-calculator");
    await say(page, "Free sample size calculator, no account needed");
    await typeIn(page.getByLabel(/^Expected proportion/), "0.3");
    await typeIn(page.getByLabel(/^Expected nonresponse or dropout/), "0.1");
    const calc = page.getByRole("button", { name: "Calculate", exact: true }).first();
    await mark(calc); await calc.click();
    await page.getByText("Required sample size").first().scrollIntoViewIfNeeded();
    await say(page, "The answer, with the formula and its reference");
    await page.waitForTimeout(1500);
    await page.mouse.wheel(0, phone ? 600 : 400);
    await page.waitForTimeout(2000);
  });

  await record(browser, info, "literature", async (page) => {
    await page.goto("/literature");
    await say(page, "Search PubMed, Europe PMC and OpenAlex in one place");
    await page.getByRole("tab", { name: "OpenAlex" }).click();
    await typeIn(page.locator("#lit-keywords"), "myopia school children");
    const toggle = page.getByRole("button", { name: /Fields and filters/ });
    if (await toggle.isVisible()) await toggle.click();
    await say(page, "Filter by where the authors work");
    await mark(page.locator("#lit-country"));
    await page.locator("#lit-country").selectOption("eac");
    await page.locator('form[aria-label="Search"]').getByRole("button", { name: /^Search/ }).first().click();
    await page.getByRole("checkbox", { name: /^Select:/ }).first().waitFor({ timeout: 45_000 });
    await say(page, "One tap repeats it on African Index Medicus and AJOL");
    await mark(page.getByRole("link", { name: /African Index Medicus/ }).first(), 1200);
    await page.getByRole("checkbox", { name: /^Select:/ }).first().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, -100);
    await say(page, "Save papers straight to your project");
    await page.getByRole("checkbox", { name: /^Select:/ }).first().check();
    await page.getByRole("checkbox", { name: /^Select:/ }).nth(1).check();
    await page.waitForTimeout(1800);
  });

  await record(browser, info, "protocol", async (page) => {
    await page.goto(`/studies/${studyId}/protocol`);
    await say(page, "Build the protocol one section at a time");
    await typeIn(page.getByLabel("Principal investigator", { exact: true }), "Dr. A. Demo");
    const save = page.getByRole("button", { name: /^Save (section|now)$/ }).first();
    await mark(save); await save.click();
    await page.getByRole("status").filter({ hasText: /All changes saved/ }).first().waitFor();
    const preview = page.getByRole("article", { name: "Protocol preview" });
    await preview.waitFor({ timeout: 15_000 });
    await preview.scrollIntoViewIfNeeded();
    await say(page, "A live preview of the protocol as you write");
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /Protocol document/ }).click();
    await say(page, "Then build the document for your ethics committee");
    await page.waitForTimeout(1200);
    const build = page.getByRole("button", { name: "Build my protocol document" });
    const open = page.getByRole("link", { name: /^Open / }).first();
    if (await build.isVisible()) { await mark(build); await build.click(); } else { await mark(open); await open.click(); }
    await page.waitForURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await say(page, "Edit it in your own words, then export to Word");
    await page.waitForTimeout(2500);
  });

  await record(browser, info, "questionnaire", async (page) => {
    await page.goto(`/studies/${studyId}/questionnaires`);
    await say(page, "Turn your variables into a questionnaire");
    const card = page.getByRole("listitem").filter({ hasText: "School eye survey" });
    const publish = card.getByRole("button", { name: "Publish for entry" });
    if (await publish.count()) { await mark(publish); await publish.click(); }
    const enter = card.getByRole("link", { name: "Enter data" });
    await enter.waitFor();
    await say(page, "Publish it, then collect data on any phone");
    await mark(enter); await enter.click();
    await typeIn(page.getByLabel("Age in years"), "11");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("radio", { name: "Yes" }).check();
    await page.getByRole("button", { name: "Next" }).click();
    const saveR = page.getByRole("button", { name: "Save response" });
    await mark(saveR); await saveR.click();
    await page.getByText(/Saved as record \d+/).waitFor();
    await say(page, "Each response lands in a dataset tied to your objectives");
    await page.waitForTimeout(2000);
  });

  await record(browser, info, "datastudio", async (page) => {
    const csv = path.join(OUT, "school-eye-survey.csv");
    writeFileSync(csv, demoCsv());
    await page.goto(`/studies/${studyId}/data`);
    await say(page, "Bring in your data, or send it from your forms");
    await page.locator('input[type=file]').first().setInputFiles(csv);
    const imp = page.getByRole("button", { name: "Import dataset" });
    await mark(imp); await imp.click();
    await page.waitForURL(/\/data\/[0-9a-f-]{36}/, { timeout: 45_000 });
    await page.getByText(/\d+ rows × \d+ variables/).waitFor({ timeout: 30_000 });
    await say(page, "Data Studio checks and describes it for you");
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "Statistical Laboratory" }).click();
    await say(page, "Pick a test. Each one states its assumptions");
    const methods = page.getByLabel("All methods");
    if (await methods.isVisible()) await methods.selectOption("crosstab");
    else await page.getByRole("navigation", { name: "Statistical methods" }).getByRole("button", { name: /Cross-tab/ }).click();
    await page.getByLabel(/^Row variable/).selectOption("school_type");
    await page.getByLabel(/^Column variable/).selectOption("myopia");
    const run = page.getByRole("button", { name: "Run analysis" });
    await mark(run); await run.focus(); await page.keyboard.press("Enter");
    await page.waitForTimeout(3500);
    await say(page, "Results come as tables you can put in your report");
    await page.mouse.wheel(0, phone ? 500 : 300);
    await page.waitForTimeout(2000);
    await page.getByRole("button", { name: "Visualization Studio" }).click();
    const chart = page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Chart" }) }).first();
    await chart.getByRole("combobox", { name: "Type" }).selectOption("box");
    await chart.getByRole("combobox", { name: "Variable" }).selectOption("screen_hours");
    await chart.getByRole("combobox", { name: "Group by" }).selectOption("myopia");
    await say(page, "Charts at 300 dpi for your dissertation");
    if (phone) await page.locator("svg").filter({ hasText: /screen_hours/ }).first().scrollIntoViewIfNeeded().catch(() => page.mouse.wheel(0, 900));
    else await page.mouse.wheel(0, 200);
    await page.waitForTimeout(2500);
  });

  await record(browser, info, "dissertation", async (page) => {
    await page.goto(`/studies/${studyId}/writing`);
    await say(page, "Start your dissertation from the protocol");
    const tpl = page.locator("#ms-template");
    await mark(tpl); await tpl.selectOption("dissertation");
    await typeIn(page.locator("#ms-title"), TITLE);
    const create = page.getByRole("button", { name: "Create and open" });
    await mark(create); await create.click();
    await page.waitForURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await say(page, "Chapters are laid out, with your protocol text in place");
    await page.waitForTimeout(1500);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(2000);
  });

  await record(browser, info, "manuscript", async (page) => {
    await page.goto(`/studies/${studyId}/writing`);
    await say(page, "When the results are in, write the paper");
    const tpl = page.locator("#ms-template");
    await mark(tpl); await tpl.selectOption("observational_article");
    await typeIn(page.locator("#ms-title"), "Prevalence of myopia among school children in Kampala");
    const create = page.getByRole("button", { name: "Create and open" });
    await mark(create); await create.click();
    await page.waitForURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await say(page, "STROBE headings, ready for your own words");
    await page.waitForTimeout(1500);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(2000);
  });
});
