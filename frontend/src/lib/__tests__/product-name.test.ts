import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// The product is spelled "ToProt" wherever a person can read it. "Toprot" stays only where a program reads it: request headers, the first
// line of an SPSS file, and the helper that corrects the plan names stored in the database.
const SRC = join(__dirname, "../..");
const READ_BY_PROGRAMS = [/X-Toprot-/g, /SPSS DATA FILE Toprot/g];

it("spells the product's name ToProt", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /\.(tsx?|css|mdx?)$/.test(f) && !f.includes("__tests__/") && f !== "lib/billing/plan-name.ts");
  expect(files.length).toBeGreaterThan(500);
  const wrong = files.flatMap((f) => readFileSync(join(SRC, f), "utf8").split("\n")
    .flatMap((line, i) => (/\bToprot\b/.test(READ_BY_PROGRAMS.reduce((l, ok) => l.replace(ok, ""), line)) ? [`${f}:${i + 1}`] : [])));
  expect(wrong).toEqual([]);
});
