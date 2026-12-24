import { expect, type Page } from "@playwright/test";

/**
 * Collects uncaught browser errors on a page, so a test can fail on a crash that shows nothing on screen.
 * Console errors are kept beside them for the failure message only (some are expected, such as a refused request).
 */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    consoleErrors.push(m.text().slice(0, 2000));
    if (process.env.E2E_PRINT_CONSOLE === "1") console.log(`[browser console] ${m.text().slice(0, 4000)}`);
  });
  Object.defineProperty(errors, "console", { value: consoleErrors, enumerable: false });
  return errors;
}

/**
 * The checks every screen gets: it loaded, it is not the error or not-found page, it has a main heading,
 * and nothing makes the page scroll sideways (the most common phone-width break).
 */
export async function expectHealthyPage(page: Page, errors: string[] = [], options: { heading?: boolean } = {}) {
  await page.waitForLoadState("domcontentloaded");
  await expect(page.getByText(/Something went wrong|Application error|Page not found/i)).toHaveCount(0);
  // Data Studio's dataset screen is a workspace with no page heading, so it passes heading: false.
  if (options.heading !== false) await expect(page.locator("h1").first()).toBeVisible();
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width + 1) return null;
    // Name the outermost elements that stick out past the screen and are not inside a box that scrolls or clips them.
    // A scrolling box clips an absolutely placed element only when it is (or contains) that element's containing block,
    // which is how a screen-reader-only label inside a sideways-scrolling table can still widen the page.
    const clipped = (el: HTMLElement) => {
      let absolute = getComputedStyle(el).position === "absolute";
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (absolute && (cs.position !== "static" || cs.transform !== "none")) absolute = cs.position === "absolute";
        if (!absolute && cs.overflowX !== "visible") return true;
      }
      return false;
    };
    const out = [...document.body.querySelectorAll<HTMLElement>("*")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.right > width + 1 && r.width > 0 && getComputedStyle(el).position !== "fixed" && !clipped(el);
    });
    const outermost = out.filter((el) => !out.includes(el.parentElement as HTMLElement));
    const describe = (el: HTMLElement) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].slice(0, 4).join(".")} "${(el.textContent ?? "").trim().slice(0, 40)}" (right ${Math.round(el.getBoundingClientRect().right)}px)`;
    if (outermost.length) return { page: document.documentElement.scrollWidth, screen: width, wide: outermost.slice(0, 5).map(describe) };
    // Everything that sticks out sits in a box that should scroll or clip it, so show the widest one's boxes up to the page.
    const widest = [...document.body.querySelectorAll<HTMLElement>("*")].sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0];
    const chain: string[] = [];
    for (let el: HTMLElement | null = widest; el; el = el.parentElement) {
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      chain.push(`${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 4).join(".")} [${Math.round(r.left)}..${Math.round(r.right)} overflow-x ${cs.overflowX} position ${cs.position} display ${cs.display}]`);
    }
    return { page: document.documentElement.scrollWidth, screen: width, wide: [], chain };
  });
  expect(overflow, `The page is wider than the screen: ${JSON.stringify(overflow)}`).toBeNull();
  const consoleErrors = (errors as string[] & { console?: string[] }).console ?? [];
  expect(errors, `Uncaught errors in the browser. Console errors: ${JSON.stringify(consoleErrors)}`).toEqual([]);
}
