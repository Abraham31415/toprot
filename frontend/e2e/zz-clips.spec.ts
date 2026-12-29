import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { needsTestDatabase } from "./helpers/env";
import { readSeed, saveQuestionnaire, signedInClient, type Seed } from "./helpers/seed";

// Temporary: screen recordings of the real app with fictional demo data, for the homepage. Never fails; problems are logged.
needsTestDatabase();
test.use({ launchOptions: { slowMo: 60 } });

const OUT = path.join(__dirname, "..", "test-results", "clips");

/** Drawn into every page of a recording: a pointer that follows the mouse and a ripple on each click. Both sit outside <body>, so zooming
 * the page (a transform on <body>) leaves them at their true size. */
const CURSOR_SCRIPT = `(() => {
  const add = () => {
    if (document.getElementById("demo-cursor") || !document.documentElement) return;
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16.5 22l-3 1.3-3.6-7.6L4 20z" fill="#142c50" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", transform: "translate(-200px,-200px)", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.25))" });
    document.documentElement.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.transform = "translate(" + (e.clientX - 4) + "px," + (e.clientY - 2) + "px)"; }, true);
    addEventListener("mousedown", (e) => {
      const r = document.createElement("div");
      Object.assign(r.style, { position: "fixed", left: e.clientX - 22 + "px", top: e.clientY - 22 + "px", width: "44px", height: "44px", borderRadius: "999px", border: "3px solid rgba(55,93,245,.85)", background: "rgba(55,93,245,.18)", zIndex: "2147483646", pointerEvents: "none", transform: "scale(.3)", opacity: "1", transition: "transform .45s ease-out, opacity .55s ease-out" });
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = "scale(1.4)"; r.style.opacity = "0"; });
      setTimeout(() => r.remove(), 700);
    }, true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add); else add();
})();`;

let zoomed = false;

async function zoomOut(page: Page) {
  if (!zoomed) return;
  zoomed = false;
  await page.evaluate(() => { document.body.style.transform = ""; }).catch(() => {});
  await page.waitForTimeout(700);
}

/** Zoom the page in on a point (viewport coordinates), so the action fills more of the frame. */
async function zoomIn(page: Page, x: number, y: number, scale = 1.55) {
  await page.evaluate(([x, y, scale]) => {
    const b = document.body;
    b.style.transition = "transform .6s cubic-bezier(.4,0,.2,1)";
    b.style.transformOrigin = `${x + scrollX}px ${y + scrollY}px`;
    b.style.transform = `scale(${scale})`;
  }, [x, y, scale] as const);
  zoomed = true;
  await page.waitForTimeout(700);
}

/** A caption bar pinned to the bottom of the screen, drawn into the page (outside <body>) so it is in the recording. */
async function say(page: Page, text: string, hold = 1300) {
  await zoomOut(page);
  await page.evaluate((t) => {
    let el = document.getElementById("demo-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "demo-caption";
      Object.assign(el.style, { position: "fixed", left: "50%", bottom: "18px", transform: "translateX(-50%)", zIndex: "2147483645", maxWidth: "min(92vw, 640px)",
        background: "rgba(20,44,80,0.94)", color: "#fff", font: "600 16px/1.35 Inter, system-ui, sans-serif", padding: "10px 18px", borderRadius: "999px",
        boxShadow: "0 6px 24px rgba(20,44,80,0.25)", textAlign: "center", transition: "opacity .3s", pointerEvents: "none" });
      document.documentElement.appendChild(el);
    }
    el.style.opacity = "0";
    setTimeout(() => { el!.textContent = t; el!.style.opacity = "1"; }, 150);
  }, text);
  await page.waitForTimeout(hold);
}

/** Move the pointer to a control (at a hand's pace) and zoom in on it. */
async function mark(el: Locator, ms = 500) {
  const page = el.page();
  await zoomOut(page);
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box) return;
  const x = box.x + Math.min(box.width / 2, 60), y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 28 });
  await zoomIn(page, x, y);
  await page.waitForTimeout(ms);
}

/** Point at a control, click it, and zoom back out. */
async function tap(el: Locator) {
  await mark(el, 350);
  await el.click();
  await el.page().waitForTimeout(500);
  await zoomOut(el.page());
}

async function typeIn(el: Locator, text: string) {
  await mark(el, 250);
  await el.click();
  await el.fill("");
  await el.pressSequentially(text, { delay: 85 });
  await el.page().waitForTimeout(500);
}

/** A beat on a result before the next step. */
const rest = (page: Page, ms = 2200) => page.waitForTimeout(ms);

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
  await context.addInitScript(CURSOR_SCRIPT);
  const page = await context.newPage();
  zoomed = false;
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
    await tap(btn);
    await typeIn(page.getByLabel("Project title"), TITLE);
    await say(page, "Choose the study design. It sets the path");
    const design = page.getByLabel("Study design");
    await mark(design);
    await design.selectOption("Descriptive cross-sectional study");
    const create = page.getByRole("button", { name: "Create project" });
    await tap(create);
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
    await tap(calc);
    await page.getByText("Required sample size").first().scrollIntoViewIfNeeded();
    await say(page, "The answer, with the formula and its reference");
    await page.waitForTimeout(1500);
    await page.mouse.wheel(0, phone ? 600 : 400);
    await page.waitForTimeout(2000);
  });

  await record(browser, info, "literature", async (page) => {
    await page.goto("/literature");
    await say(page, "Search PubMed, Europe PMC and OpenAlex in one place");
    await tap(page.getByRole("tab", { name: "OpenAlex" }));
    await typeIn(page.locator("#lit-keywords"), "myopia school children");
    const toggle = page.getByRole("button", { name: /Fields and filters/ });
    if (await toggle.isVisible()) await tap(toggle);
    await say(page, "Filter by where the authors work");
    await mark(page.locator("#lit-country"));
    await page.locator("#lit-country").selectOption("eac");
    await tap(page.locator('form[aria-label="Search"]').getByRole("button", { name: /^Search/ }).first());
    await page.getByRole("checkbox", { name: /^Select:/ }).first().waitFor({ timeout: 45_000 });
    await rest(page, 1800);
    await say(page, "One tap repeats it on African Index Medicus and AJOL");
    await mark(page.getByRole("link", { name: /African Index Medicus/ }).first(), 1200);
    await page.getByRole("checkbox", { name: /^Select:/ }).first().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, -100);
    await say(page, "Save papers straight to your project");
    await tap(page.getByRole("checkbox", { name: /^Select:/ }).first());
    await tap(page.getByRole("checkbox", { name: /^Select:/ }).nth(1));
    await page.waitForTimeout(1800);
  });

  await record(browser, info, "protocol", async (page) => {
    await page.goto(`/studies/${studyId}/protocol`);
    await say(page, "Build the protocol one section at a time");
    await typeIn(page.getByLabel("Principal investigator", { exact: true }), "Dr. A. Demo");
    const save = page.getByRole("button", { name: /^Save (section|now)$/ }).first();
    await tap(save);
    await page.getByRole("status").filter({ hasText: /All changes saved/ }).first().waitFor();
    const preview = page.getByRole("article", { name: "Protocol preview" });
    await preview.waitFor({ timeout: 15_000 });
    await preview.scrollIntoViewIfNeeded();
    await say(page, "A live preview of the protocol as you write");
    await page.waitForTimeout(1200);
    await tap(page.getByRole("button", { name: /Protocol document/ }));
    await say(page, "Then build the document for your ethics committee");
    await page.waitForTimeout(1200);
    const build = page.getByRole("button", { name: "Build my protocol document" });
    const open = page.getByRole("link", { name: /^Open / }).first();
    if (await build.isVisible()) { await tap(build); } else { await tap(open); }
    await page.waitForURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await say(page, "Edit it in your own words, then export to Word");
    await page.waitForTimeout(2500);
  });

  await record(browser, info, "questionnaire", async (page) => {
    await page.goto(`/studies/${studyId}/questionnaires`);
    await say(page, "Turn your variables into a questionnaire");
    const card = page.getByRole("listitem").filter({ hasText: "School eye survey" });
    const publish = card.getByRole("button", { name: "Publish for entry" });
    if (await publish.count()) { await tap(publish); }
    const enter = card.getByRole("link", { name: "Enter data" });
    await enter.waitFor();
    await say(page, "Publish it, then collect data on any phone");
    await tap(enter);
    await typeIn(page.getByLabel("Age in years"), "11");
    await tap(page.getByRole("button", { name: "Next" }));
    await tap(page.getByRole("radio", { name: "Yes" }));
    await tap(page.getByRole("button", { name: "Next" }));
    const saveR = page.getByRole("button", { name: "Save response" });
    await tap(saveR);
    await page.getByText(/Saved as record \d+/).waitFor();
    await rest(page, 1500);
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
    await tap(imp);
    await page.waitForURL(/\/data\/[0-9a-f-]{36}/, { timeout: 45_000 });
    await page.getByText(/\d+ rows × \d+ variables/).waitFor({ timeout: 30_000 });
    await say(page, "Data Studio checks and describes it for you");
    await page.waitForTimeout(1200);
    await tap(page.getByRole("button", { name: "Statistical Laboratory" }));
    await say(page, "Pick a test. Each one states its assumptions");
    const methods = page.getByLabel("All methods");
    if (await methods.isVisible()) await methods.selectOption("crosstab");
    else await tap(page.getByRole("navigation", { name: "Statistical methods" }).getByRole("button", { name: /Cross-tab/ }));
    await page.getByLabel(/^Row variable/).selectOption("school_type");
    await page.getByLabel(/^Column variable/).selectOption("myopia");
    const run = page.getByRole("button", { name: "Run analysis" });
    await mark(run); await run.focus(); await page.keyboard.press("Enter");
    await page.waitForTimeout(3000);
    await rest(page);
    await say(page, "Results come as tables you can put in your report");
    await page.mouse.wheel(0, phone ? 500 : 300);
    await page.waitForTimeout(2000);
    await tap(page.getByRole("button", { name: "Visualization Studio" }));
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
    await tap(create);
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
    await tap(create);
    await page.waitForURL(/\/writing\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await say(page, "STROBE headings, ready for your own words");
    await page.waitForTimeout(1500);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(2000);
  });
});
