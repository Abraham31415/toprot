import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    // DB tests share one scratch Postgres database; run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    // Database suites build a scratch database from every migration in beforeAll; on a slow or busy machine that takes over 10 s.
    hookTimeout: 60_000,
  },
});
