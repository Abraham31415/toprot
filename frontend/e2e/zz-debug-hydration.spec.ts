// TEMPORARY, removed before merge: finds the text that differs between the server's HTML and the page after React loads it,
// to trace the protocol page's React error #418. Runs only with E2E_HYDRATION_DEBUG=1.
import { test } from "@playwright/test";
import { readSeed } from "./helpers/seed";

test.skip(process.env.E2E_HYDRATION_DEBUG !== "1", "debug only");

test("protocol page text: server vs browser", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const url = `/studies/${seed.studyId}/protocol`;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  const html = await (await page.request.get(url)).text();
  // Every text node's words, from the server's HTML (scripts and templates removed) and from the page as the browser shows it.
  const serverTexts: string[] = await page.evaluate((h) => {
    const doc = new DOMParser().parseFromString(h, "text/html");
    doc.querySelectorAll("script, template, style, noscript").forEach((n) => n.remove());
    const out: string[] = []; const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const t = (n.textContent ?? "").replace(/\s+/g, " ").trim(); if (t) out.push(t); }
    return out;
  }, html);
  const clientTexts: string[] = await page.evaluate(() => {
    const out: string[] = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const p = n.parentElement; if (p && ["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"].includes(p.tagName)) continue; const t = (n.textContent ?? "").replace(/\s+/g, " ").trim(); if (t) out.push(t); }
    return out;
  });
  const s = new Set(serverTexts), c = new Set(clientTexts);
  console.log(`[hydration] page errors: ${JSON.stringify(errors)}`);
  console.log(`[hydration] only in the browser: ${JSON.stringify([...c].filter((l) => !s.has(l)).slice(0, 60))}`);
  console.log(`[hydration] only in the server HTML: ${JSON.stringify([...s].filter((l) => !c.has(l)).slice(0, 60))}`);
});
