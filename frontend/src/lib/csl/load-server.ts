import { readFile } from "node:fs/promises";
import path from "node:path";
import { neededLocales, parseStyleMeta, type Locales } from "./engine";
import { fetchLocale, fetchOfficialStyle } from "./server";
import { BUNDLED_LOCALES, isBundledStyle, isLocaleId, isStyleId } from "./styles";
import type { LoadedStyle } from "./client";

// Server-side twin of loadStyle() in client.ts. Bundled styles and locales are read from public/csl (traced into the
// function bundle by next.config); anything else, or a bundled file that cannot be read, comes from the official repository.

const PUBLIC_CSL = path.join(process.cwd(), "public", "csl");
const cache = new Map<string, LoadedStyle>();

type Deps = { read?: (file: string) => Promise<string>; fetch?: typeof fetch };

async function bundled(file: string, read: (f: string) => Promise<string>): Promise<string | null> {
  try { return await read(path.join(PUBLIC_CSL, file)); } catch { return null; }
}

export async function loadStyleServer(id: string, deps: Deps = {}): Promise<LoadedStyle> {
  if (!isStyleId(id)) throw new Error("That is not a valid style name.");
  const hit = cache.get(id);
  if (hit) return hit;
  const read = deps.read ?? ((f: string) => readFile(f, "utf8"));
  const f = deps.fetch ?? fetch;

  let xml: string | null = null, title = "", parent: string | undefined;
  if (isBundledStyle(id)) {
    xml = await bundled(path.join("styles", `${id}.csl`), read);
    if (xml) title = parseStyleMeta(xml).title;
  }
  if (!xml) ({ xml, title, parent } = await fetchOfficialStyle(id, f));

  const locales: Locales = {};
  for (const l of neededLocales(xml)) {
    if (!isLocaleId(l)) continue;
    const local = BUNDLED_LOCALES.includes(l) ? await bundled(path.join("locales", `locales-${l}.xml`), read) : null;
    if (local) { locales[l] = local; continue; }
    try { locales[l] = await fetchLocale(l, f); } catch { /* falls back to en-US below */ }
  }
  if (!locales["en-US"]) {
    const en = await bundled(path.join("locales", "locales-en-US.xml"), read);
    locales["en-US"] = en ?? (await fetchLocale("en-US", f));
  }
  const loaded: LoadedStyle = { id, xml, title, parent, locales };
  cache.set(id, loaded);
  return loaded;
}

/** For tests only. */
export function clearServerStyleCache() { cache.clear(); }
