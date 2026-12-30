import { test } from "@playwright/test";
test.use({ storageState: { cookies: [], origins: [] } });
for (const path of ["/login", "/register"]) {
  test(`shot ${path}`, async ({ page }, info) => {
    await page.goto(path);
    await page.getByRole("button", { name: /with Microsoft/ }).waitFor();
    const buf = await page.screenshot({ fullPage: true, type: "jpeg", quality: 80 });
    const b64 = buf.toString("base64");
    const name = `${info.project.name}${path.replace("/", "-")}`;
    for (let i = 0; i < b64.length; i += 8000) console.log(`SHOT ${name} ${i / 8000} ${b64.slice(i, i + 8000)}`);
    console.log(`SHOTEND ${name}`);
  });
}
