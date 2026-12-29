import { test, type Locator, type Page } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";

// Temporary: pictures of the homepage design mockup. Never fails; problems are logged.
test.use({ storageState: { cookies: [], origins: [] } });

async function out(name: string, img: Buffer) {
  const b64 = img.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT ${name} ${i / 4000} ${b64.slice(i, i + 4000)}`);
}
async function view(name: string, page: Page) { await page.waitForTimeout(500); await out(name, await page.screenshot({ type: "jpeg", quality: 82, scale: "css" })); }
async function part(name: string, el: Locator) { await el.scrollIntoViewIfNeeded(); await el.page().waitForTimeout(700); await out(name, await el.screenshot({ type: "jpeg", quality: 82, scale: "css" })); }

test("homepage mockup pictures", async ({ page }, info) => {
  test.setTimeout(240_000);
  const v = info.project.name;
  const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { console.log(`SHOTERR ${v} ${name} ${(e as Error).message.slice(0, 300)}`); } };
  const errors = watchErrors(page);
  await page.goto("/");
  await page.waitForLoadState("networkidle").catch(() => {});
  await step("healthy", async () => { await expectHealthyPage(page, errors); console.log(`HEALTHY ${v} ok`); });
  await view(`hero-${v}.jpg`, page);
  for (let y = 0; y < 16000; y += 800) { await page.mouse.wheel(0, 800); await page.waitForTimeout(120); }
  await page.addStyleTag({ content: "header { visibility: hidden !important; }" });
  const sec = (id: string) => page.locator(`section[aria-labelledby="${id}"]`);
  for (const [n, id] of [["demo", "demo-h"], ["stages", "stages-h"], ["tools", "tools-h"], ["why", "different-h"], ["plans", "plans-h"], ["trust", "trust-h"], ["faq", "faq-h"]] as const) {
    await step(n, () => part(`${n}-${v}.jpg`, sec(id)));
  }
  if (v === "laptop") await step("full", async () => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(800); await out(`full-${v}.jpg`, await page.screenshot({ type: "jpeg", quality: 70, fullPage: true, scale: "css" })); });
});
