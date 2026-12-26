import { expect, test } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { readSeed } from "./helpers/seed";

// The conceptual framework builder: variables given a group share one box, drawn the usual way, and the diagram opens full screen
// with zoom on a phone without widening the page.
needsTestDatabase();

test("group variables, draft the framework and open it full screen", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const errors = watchErrors(page);
  await page.goto(`/studies/${seed.studyId}/protocol`);
  await expectHealthyPage(page, errors);
  await page.getByRole("button", { name: /\d+\. Variables/ }).first().click();
  await expect(page.getByRole("heading", { name: "Variables", level: 2 })).toBeVisible();

  // Two new variables in one group, and an outcome.
  const names = page.getByLabel(/^Variable \d+ name$/);
  const add = async (name: string, role: string, group: string) => {
    await page.getByRole("button", { name: "+ Add variable" }).click();
    const n = await names.count();
    await page.getByLabel(`Variable ${n} name`, { exact: true }).fill(name);
    await page.getByLabel(`Variable ${n} role`, { exact: true }).selectOption(role);
    await page.getByLabel(`Variable ${n} group`, { exact: true }).fill(group);
  };
  await add("E2E biomass fuel", "exposure", "E2E environment");
  await add("E2E occupational dust", "covariate", "E2E environment");
  await add("E2E cataract", "outcome", "E2E eye findings");
  await expect(page.getByRole("status").filter({ hasText: /All changes saved/ }).first()).toBeVisible({ timeout: 15_000 });

  // Draw it again from the variables (a retry finds a framework already drawn), then check the group box.
  const draft = page.getByRole("button", { name: "Draft from my variables" });
  const again = page.getByRole("button", { name: "Start again from my variables" });
  await expect(draft.or(again).first()).toBeVisible();
  if (await draft.isVisible()) await draft.click(); else await again.click();
  const diagram = page.getByRole("img", { name: "Conceptual framework diagram" });
  await expect(diagram).toBeVisible();
  await expect(diagram.getByText("E2E environment")).toBeVisible();
  // The row wraps: the name on one line, the confounder mark on the next.
  await expect(diagram.getByText("• E2E occupational dust", { exact: true })).toBeVisible();
  await expect(diagram.getByText("(confounder)", { exact: true }).first()).toBeVisible();
  await expectHealthyPage(page, errors);

  // Full screen with zoom, and back.
  await page.getByRole("button", { name: "Full screen" }).click();
  const full = page.getByRole("dialog", { name: "Conceptual framework, full screen" });
  await expect(full).toBeVisible();
  await full.getByRole("button", { name: "Zoom in" }).click();
  await expect(full.getByText("120%")).toBeVisible();
  await expectHealthyPage(page, errors);
  await full.getByRole("button", { name: "Done" }).click();
  await expect(full).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /All changes saved/ }).first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});
