// Copies supabase/migrations into a throwaway Supabase CLI folder for the end-to-end tests.
// Some migrations share a version number (fine when pasted by hand, refused by the CLI), so each file that
// repeats or goes backwards gets the next free number. Files keep the order the unit-test harness uses (sorted names).
// Usage: node copy-migrations.mjs <from-dir> <to-dir>
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error("usage: node copy-migrations.mjs <from-dir> <to-dir>");
mkdirSync(to, { recursive: true });
let last = 0n;
let renamed = 0;
for (const name of readdirSync(from).filter((f) => f.endsWith(".sql")).sort()) {
  const m = /^(\d+)_(.+)$/.exec(name);
  if (!m) throw new Error(`migration without a version number: ${name}`);
  let version = BigInt(m[1]);
  if (version <= last) { version = last + 1n; renamed++; }
  last = version;
  copyFileSync(path.join(from, name), path.join(to, `${version}_${m[2]}`));
}
console.log(`copied migrations into ${to} (${renamed} renumbered)`);
