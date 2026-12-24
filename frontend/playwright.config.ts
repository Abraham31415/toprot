import { defineConfig, devices } from "@playwright/test";

// End-to-end tests. See e2e/README.md for how CI runs them and how to run them yourself.
const PORT = Number(process.env.E2E_PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
// E2E_DEV=1 runs against `next dev`, whose React errors are not shortened (slower: each page compiles on first visit).
const DEV = process.env.E2E_DEV === "1";

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: DEV ? 300_000 : 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 3 : undefined,
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: DEV ? 180_000 : 30_000,
  },
  projects: [
    { name: "setup", testMatch: /global\.setup\.ts/ },
    {
      name: "phone",
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"], storageState: "e2e/.auth/phone.json" },
    },
    {
      name: "laptop",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 768 }, storageState: "e2e/.auth/laptop.json" },
    },
  ],
  // Starts the built app (run `npm run build` first). Set E2E_BASE_URL to test a server that is already running instead.
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: DEV ? `npx next dev -p ${PORT}` : `npx next start -p ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: DEV ? 300_000 : 120_000,
  },
});
