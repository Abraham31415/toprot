import { test, type Page } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";

// Temporary: pictures of the new homepage at phone and laptop width. Never fails; problems are logged.
test.use({ storageState: { cookies: [], origins: [] } });

async function log(name: string, page: Page, full = false) {
  await page.waitForTimeout(600);
  const img = await page.screenshot({ type: "jpeg", quality: 82, fullPage: full, scale: "css" });
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${name} ${i / 4000} ${b64.slice(i, i + 4000)}`);
}

test("homepage pictures", async ({ page }, info) => {
  test.setTimeout(240_000);
  const v = info.project.name;
  const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { console.log(`SHOTERR ${v} ${name} ${(e as Error).message.slice(0, 300)}`); } };
  const errors = watchErrors(page);
  await page.goto("/");
  await step("healthy", async () => { await expectHealthyPage(page, errors); console.log(`HEALTHY ${v} ok`); });
  await log(`hero-${v}.jpg`, page);
  // Scroll through so lazy clips start, then take the whole page.
  for (let y = 0; y < 14000; y += 700) { await page.mouse.wheel(0, 700); await page.waitForTimeout(150); }
  await page.waitForTimeout(1500);
  await step("full", () => log(`full-${v}.jpg`, page, true));
  await step("demo", async () => { await page.locator("#demo").scrollIntoViewIfNeeded(); await log(`demo-${v}.jpg`, page); });
  await step("walkthrough", async () => {
    await page.getByRole("button", { name: /Play the walkthrough/ }).click();
    await page.waitForTimeout(6000);
    const t = await page.locator("#demo video").evaluate((el) => (el as HTMLVideoElement).currentTime);
    console.log(`VIDEO ${v} walkthrough currentTime ${t}`);
    await log(`walkthrough-playing-${v}.jpg`, page);
    await page.locator("#demo video").evaluate((el) => (el as HTMLVideoElement).pause());
  });
  await step("lifecycle", async () => {
    const tab = page.getByRole("tab", { name: /Research execution/ });
    await tab.scrollIntoViewIfNeeded(); await tab.click();
    await page.waitForTimeout(3000);
    const playing = await page.getByRole("tabpanel").first().locator("video").evaluate((el) => !(el as HTMLVideoElement).paused && (el as HTMLVideoElement).currentTime > 0);
    console.log(`VIDEO ${v} lifecycle playing ${playing}`);
    await page.getByRole("tab", { name: /Research execution/ }).press("ArrowRight");
    console.log(`KEY ${v} selected ${await page.getByRole("tab", { name: /Dissertation builder/ }).getAttribute("aria-selected")}`);
    await page.getByRole("tab", { name: /Research execution/ }).click();
    await page.locator("#stages-h").scrollIntoViewIfNeeded();
    await log(`lifecycle-${v}.jpg`, page);
  });
  await step("features", async () => {
    const tab = page.getByRole("tab", { name: "Data Studio" });
    await tab.scrollIntoViewIfNeeded(); await tab.click();
    await page.waitForTimeout(3000);
    await page.locator("#features-h").scrollIntoViewIfNeeded();
    await log(`features-${v}.jpg`, page);
  });
  await step("plans", async () => {
    await page.locator("#plans-h").scrollIntoViewIfNeeded(); await log(`plans-${v}.jpg`, page);
    const annual = page.getByRole("radio", { name: /Annual/ }).or(page.getByRole("tab", { name: /Annual/ })).or(page.getByRole("button", { name: /Annual/ })).first();
    if (await annual.count()) { await annual.click(); await page.waitForTimeout(500); await page.locator("#plans-h").scrollIntoViewIfNeeded(); await log(`plans-annual-${v}.jpg`, page); }
    await page.getByText("Compare every limit, stage by stage").click();
    await page.waitForTimeout(600);
    await page.getByRole("table").first().scrollIntoViewIfNeeded();
    await log(`plans-table-${v}.jpg`, page);
  });
  await step("why", async () => { await page.locator("#different-h").scrollIntoViewIfNeeded(); await log(`why-${v}.jpg`, page); });
  await step("faq", async () => { await page.locator("#faq-h").scrollIntoViewIfNeeded(); await log(`faq-${v}.jpg`, page); });
  await step("tools", async () => { await page.locator("#tools-h").scrollIntoViewIfNeeded(); await log(`tools-${v}.jpg`, page); });
  await step("trust", async () => { await page.locator("#trust-h").scrollIntoViewIfNeeded(); await log(`trust-${v}.jpg`, page); });
  await step("pricing", async () => { const e2 = watchErrors(page); await page.goto("/pricing"); await expectHealthyPage(page, e2); console.log(`HEALTHY ${v} pricing ok`); });
});
