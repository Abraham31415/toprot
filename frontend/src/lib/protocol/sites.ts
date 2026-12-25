// Study sites, worldwide (reorganisation plan, PR 9). A protocol has one or more sites, each with its name, ROR id (from the free
// Research Organization Registry, when picked from its search), country (ISO 3166 two-letter code), city and planned sample size. Stored
// in protocol_versions.sites; the old single `site` column stays and holds the first site's name, so everything that reads it still works.
// The first site's country, and its world region, tell the Background assistant where to look for the local and regional burden.

import { COUNTRY_NAMES } from "./country-names";

export type StudySite = {
  name: string;
  ror_id?: string;
  /** ISO 3166-1 alpha-2, upper case. */
  country?: string;
  city?: string;
  /** Planned participants at this site. */
  sample_size?: number | null;
  /** Expected eligible patients a week at this site, for sharing the sample size across sites in proportion to their flow. */
  flow?: number | null;
  /** A UN subregion chosen by hand, in place of the one that follows from the country. */
  region?: string;
};

/** UN M49 subregions and their countries and territories (two-letter codes). */
const REGION_COUNTRIES: Record<string, string> = {
  "Eastern Africa": "BI KM DJ ER ET KE MG MW MU YT MZ RE RW SC SO SS TZ UG ZM ZW IO TF",
  "Middle Africa": "AO CM CF TD CG CD GQ GA ST",
  "Northern Africa": "DZ EG LY MA SD TN EH",
  "Southern Africa": "BW SZ LS NA ZA",
  "Western Africa": "BJ BF CV CI GM GH GN GW LR ML MR NE NG SH SN SL TG",
  "Caribbean": "AI AG AW BS BB BQ VG KY CU CW DM DO GD GP HT JM MQ MS PR BL KN LC MF VC SX TT TC VI",
  "Central America": "BZ CR SV GT HN MX NI PA",
  "South America": "AR BO BV BR CL CO EC FK GF GY PY PE GS SR UY VE",
  "Northern America": "BM CA GL PM US",
  "Central Asia": "KZ KG TJ TM UZ",
  "Eastern Asia": "CN HK MO KP JP MN KR TW",
  "South-eastern Asia": "BN KH ID LA MY MM PH SG TH TL VN",
  "Southern Asia": "AF BD BT IN IR MV NP PK LK",
  "Western Asia": "AM AZ BH CY GE IQ IL JO KW LB OM QA SA PS SY TR AE YE",
  "Eastern Europe": "BY BG CZ HU PL MD RO RU SK UA",
  "Northern Europe": "AX DK EE FO FI GG IS IE IM JE LV LT NO SJ SE GB",
  "Southern Europe": "AL AD BA HR GI GR VA IT MT ME MK PT SM RS SI ES XK",
  "Western Europe": "AT BE FR DE LI LU MC NL CH",
  "Australia and New Zealand": "AU CX CC HM NZ NF",
  "Melanesia": "FJ NC PG SB VU",
  "Micronesia": "GU KI MH FM NR MP PW UM",
  "Polynesia": "AS CK PF NU PN WS TK TO TV WF",
  "Antarctica": "AQ",
};

export const REGIONS = Object.keys(REGION_COUNTRIES);
const REGION_OF = new Map<string, string>(Object.entries(REGION_COUNTRIES).flatMap(([r, cs]) => cs.split(" ").map((c) => [c, r] as const)));
export const COUNTRY_CODES = [...REGION_OF.keys()];

const NAME_OF = new Map<string, string>(COUNTRY_NAMES);
/** The country's English name, the same on the server and in every browser. */
export function countryName(code: string | undefined | null): string {
  const c = (code ?? "").toUpperCase();
  return c ? NAME_OF.get(c) ?? c : "";
}

/** Every country, by name, for a picker. */
export function countryList(): { code: string; name: string }[] {
  return COUNTRY_NAMES.filter(([code]) => REGION_OF.has(code)).map(([code, name]) => ({ code, name }));
}

export const regionOf = (country: string | undefined | null): string => REGION_OF.get((country ?? "").toUpperCase()) ?? "";
/** The site's region: the one chosen by hand, else the one that follows from its country. */
export const siteRegion = (s: StudySite | undefined): string => (s?.region && REGIONS.includes(s.region) ? s.region : regionOf(s?.country));

const MAX_SITES = 30;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The stored sites as a clean list; an older protocol with only the single site field gives that site, with no country. */
export function cleanSites(raw: unknown, legacySite?: string | null): StudySite[] {
  const out: StudySite[] = [];
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (!r || typeof r !== "object" || Array.isArray(r)) continue;
      const x = r as Record<string, unknown>;
      const site: StudySite = { name: text(x.name, 300) };
      const ror = text(x.ror_id, 100);
      if (/^https:\/\/ror\.org\/0[a-z0-9]{6}\d{2}$/.test(ror)) site.ror_id = ror;
      const country = text(x.country, 2).toUpperCase();
      if (REGION_OF.has(country)) site.country = country;
      const city = text(x.city, 120);
      if (city) site.city = city;
      const n = typeof x.sample_size === "number" ? x.sample_size : typeof x.sample_size === "string" && x.sample_size.trim() ? Number(x.sample_size) : NaN;
      if (Number.isInteger(n) && n > 0 && n <= 10_000_000) site.sample_size = n;
      const f = typeof x.flow === "number" ? x.flow : typeof x.flow === "string" && x.flow.trim() ? Number(x.flow) : NaN;
      if (Number.isFinite(f) && f > 0 && f <= 1_000_000) site.flow = Math.round(f * 10) / 10;
      const region = text(x.region, 60);
      if (REGIONS.includes(region)) site.region = region;
      if (site.name || site.country || site.city) out.push(site);
      if (out.length >= MAX_SITES) break;
    }
  }
  if (!out.length && legacySite && legacySite.trim()) out.push({ name: legacySite.trim().slice(0, 300) });
  return out;
}

/** "Name, City, Country", leaving out what is not known. */
export function siteLabel(s: StudySite): string {
  return [s.name, s.city, countryName(s.country)].filter(Boolean).join(", ");
}

/** Several sites read as one line, for the single site field and the protocol text. */
export function sitesText(sites: StudySite[]): string {
  return sites.filter((s) => s.name).map(siteLabel).join("; ");
}

/** When two or more sites have planned sample sizes, their sum and whether it differs from the protocol's sample size. */
export function sitesSampleCheck(sites: StudySite[], total: number | null | undefined): { sum: number; differs: boolean } | null {
  const sized = sites.filter((s) => s.sample_size);
  if (sites.length < 2 || !sized.length) return null;
  const sum = sized.reduce((n, s) => n + (s.sample_size ?? 0), 0);
  return { sum, differs: !!total && sum !== total };
}

/**
 * The sample size shared across sites in proportion to each site's expected weekly patient flow, as whole participants that add up to
 * the total (largest remainder: each site gets its share rounded down, then the sites with the largest leftover fractions get one more).
 * Null unless there are two or more sites, every site has a flow, and the total is a positive whole number.
 */
export function allocateByFlow(sites: StudySite[], total: number | null | undefined): number[] | null {
  if (sites.length < 2 || !total || !Number.isInteger(total) || total < 1 || sites.some((s) => !s.flow || s.flow <= 0)) return null;
  const sum = sites.reduce((n, s) => n + (s.flow ?? 0), 0);
  const exact = sites.map((s) => (total * (s.flow ?? 0)) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

/** The allocation as table rows: site, weekly flow, its proportion of the combined flow, and its planned sample size. */
export function allocationRows(sites: StudySite[]): { site: string; flow: number; proportion: number; sample: number }[] | null {
  const named = sites.filter((s) => s.name);
  if (named.length < 2 || named.some((s) => !s.flow || !s.sample_size)) return null;
  const sum = named.reduce((n, s) => n + (s.flow ?? 0), 0);
  return named.map((s) => ({ site: s.name, flow: s.flow!, proportion: s.flow! / sum, sample: s.sample_size! }));
}

/** Whether any site is in this country (two-letter code). */
export const hasCountry = (sites: StudySite[], code: string) => sites.some((s) => s.country === code.toUpperCase());

/**
 * A ROR search result, as returned by the ROR API (v2, and the older v1 shape), turned into a site. Null for a record without a name.
 * https://ror.readme.io/docs/rest-api
 */
export function siteFromRor(item: unknown): StudySite | null {
  if (!item || typeof item !== "object") return null;
  const r = item as Record<string, unknown>;
  const names = Array.isArray(r.names) ? (r.names as { value?: unknown; types?: unknown }[]) : [];
  const display = names.find((n) => Array.isArray(n.types) && (n.types as unknown[]).includes("ror_display")) ?? names[0];
  const name = text(display?.value ?? r.name, 300);
  if (!name) return null;
  const loc = Array.isArray(r.locations) ? (r.locations[0] as { geonames_details?: Record<string, unknown> } | undefined)?.geonames_details : undefined;
  const v1Country = (r.country as Record<string, unknown> | undefined)?.country_code;
  const v1City = Array.isArray(r.addresses) ? (r.addresses[0] as Record<string, unknown> | undefined)?.city : undefined;
  return cleanSites([{ name, ror_id: r.id, country: loc?.country_code ?? v1Country, city: loc?.name ?? v1City }])[0] ?? null;
}

/** The ROR search address for a typed name. Searching runs from the browser, after a short pause in typing. */
export const rorSearchUrl = (query: string) => `https://api.ror.org/v2/organizations?query=${encodeURIComponent(query.trim().slice(0, 200))}`;

/**
 * Sites and ethics committees from the person's own earlier protocols, newest first and without repeats, to suggest again.
 * `rows` are protocol versions with their site, sites and ethics committee.
 */
export function rememberedChoices(rows: { site?: string | null; sites?: unknown; ethical_approval_body?: string | null }[], max = 20): { sites: StudySite[]; ethics: string[] } {
  const sites = new Map<string, StudySite>();
  const ethics = new Map<string, string>();
  for (const r of rows) {
    for (const s of cleanSites(r.sites, r.site)) {
      if (!s.name) continue;
      const key = siteLabel(s).toLowerCase();
      if (!sites.has(key) && sites.size < max) sites.set(key, { name: s.name, ...(s.ror_id ? { ror_id: s.ror_id } : {}), ...(s.country ? { country: s.country } : {}), ...(s.city ? { city: s.city } : {}) });
    }
    const e = (r.ethical_approval_body ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (e && !ethics.has(e.toLowerCase()) && ethics.size < max) ethics.set(e.toLowerCase(), e);
  }
  return { sites: [...sites.values()], ethics: [...ethics.values()] };
}

/** "Name (City, Country)", for a sentence. */
export function siteInSentence(s: StudySite): string {
  const place = [s.city, countryName(s.country)].filter(Boolean).join(", ");
  return place ? `${s.name} (${place})` : s.name;
}

/** The sites as words in a sentence: "A", "A and B", "A, B and C". */
export function sitesPhrase(sites: StudySite[]): string {
  const parts = sites.filter((s) => s.name).map(siteInSentence);
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
