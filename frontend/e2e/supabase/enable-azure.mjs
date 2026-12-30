// Switches on Supabase's Azure (Microsoft) provider in a throwaway local Supabase, with a made-up client, so the
// "Sign in with Microsoft" button shows and microsoft-signin.spec.ts can check where it goes. Microsoft is never contacted.
// Usage: node e2e/supabase/enable-azure.mjs <supabase dir holding config.jsonc or config.toml>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("Give the supabase folder.");
const settings = { enabled: true, client_id: "e2e-test-client", secret: "e2e-test-secret", url: "https://login.microsoftonline.com/common" };

const jsonc = join(dir, "config.jsonc");
const toml = join(dir, "config.toml");
if (existsSync(jsonc)) {
  const text = readFileSync(jsonc, "utf8");
  if (/^\s*"azure"\s*:/m.test(text)) throw new Error("config.jsonc already has an azure entry; update enable-azure.mjs");
  const anchor = /^(\s*)"external"\s*:\s*\{[ \t]*$/m;
  const m = text.match(anchor);
  if (!m) throw new Error("config.jsonc has no auth.external block; update enable-azure.mjs");
  const entry = `\n${m[1]}  "azure": ${JSON.stringify(settings)},`;
  writeFileSync(jsonc, text.replace(anchor, (line) => line + entry));
  console.log("Azure provider switched on in config.jsonc");
} else if (existsSync(toml)) {
  const text = readFileSync(toml, "utf8");
  if (/^\[auth\.external\.azure\]/m.test(text)) throw new Error("config.toml already has an Azure section; update enable-azure.mjs");
  const lines = Object.entries(settings).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join("\n");
  writeFileSync(toml, `${text}\n[auth.external.azure]\n${lines}\n`);
  console.log("Azure provider switched on in config.toml");
} else {
  throw new Error(`No config.jsonc or config.toml in ${dir}`);
}
