import { expect, type Page } from "@playwright/test";

/** Collects uncaught browser errors on a page, so a test can fail on a crash that shows nothing on screen. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/**
 * The checks every screen gets: it loaded, it is not the error or not-found page, it has a main heading,
 * and nothing makes the page scroll sideways (the most common phone-width break).
 */
export async function expectHealthyPage(page: Page, errors: string[] = []) {
  await page.waitForLoadState("domcontentloaded");
  await expect(page.getByText(/Something went wrong|Application error|Page not found/i)).toHaveCount(0);
  await expect(page.locator("h1").first()).toBeVisible();
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width + 1) return null;
    // Name the widest elements so the failure says what to fix.
    const wide = [...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.getBoundingClientRect().right > width + 1 && getComputedStyle(el).position !== "fixed")
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].slice(0, 3).join(".")} (right ${Math.round(el.getBoundingClientRect().right)}px)`);
    return { page: document.documentElement.scrollWidth, screen: width, wide };
  });
  expect(overflow, `The page is wider than the screen: ${JSON.stringify(overflow)}`).toBeNull();
  expect(errors, "Uncaught errors in the browser").toEqual([]);
}
