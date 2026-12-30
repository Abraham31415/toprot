import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

// A page or layout that sets `openGraph` replaces all of the site's share details, the picture included. Without a picture of its own,
// a link to that page is shared with none.
const APP = join(process.cwd(), "src/app");
const own = (readdirSync(APP, { recursive: true }) as string[]).filter((f) => /(^|[\\/])(page|layout)\.tsx$/.test(f) && /\bopenGraph\s*:/.test(readFileSync(join(APP, f), "utf8")));

describe("share pictures", () => {
  it("are there for every page that sets its own share details", () => {
    expect(own.length).toBeGreaterThanOrEqual(3);
    expect(own.filter((f) => !existsSync(join(APP, dirname(f), "opengraph-image.tsx")))).toEqual([]);
  });
});
