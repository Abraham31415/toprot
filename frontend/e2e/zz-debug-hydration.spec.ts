// TEMPORARY, removed before merge: finds the text that differs between the server's HTML and the page after React loads it,
// to trace the protocol page's React error #418. Runs only with E2E_HYDRATION_DEBUG=1.
import { test } from "@playwright/test";
import { readSeed } from "./helpers/seed";

test.skip(process.env.E2E_HYDRATION_DEBUG !== "1", "debug only");

const lines = (t: string) => new Set(t.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 1));

test("protocol page text: server vs browser", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const url = `/studies/${seed.studyId}/protocol`;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  const html = await (await page.request.get(url)).text();
  // The server's text, read by the browser's own parser with scripts and templates removed.
  const serverText = await page.evaluate((h) => {
    const doc = new DOMParser().parseFromString(h, "text/html");
    doc.querySelectorAll("script, template, style").forEach((n) => n.remove());
    return (doc.body as HTMLElement).innerText ?? doc.body.textContent ?? "";
  }, html);
  const clientText = await page.evaluate(() => document.body.innerText);
  const s = lines(serverText), c = lines(clientText);
  console.log(`[hydration] page errors: ${JSON.stringify(errors)}`);
  console.log(`[hydration] only in the browser: ${JSON.stringify([...c].filter((l) => !s.has(l)).slice(0, 40))}`);
  console.log(`[hydration] only in the server HTML: ${JSON.stringify([...s].filter((l) => !c.has(l)).slice(0, 40))}`);
});
