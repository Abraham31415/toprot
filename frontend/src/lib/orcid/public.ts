import { COUNTRY_NAMES } from "@/lib/protocol/country-names";
import { isValidOrcid, orcidBase, orcidConfigured } from "./orcid";

// Reads public ORCID records through ORCID's free Public API (https://info.orcid.org/documentation/features/public-api/). Only what
// the researcher has made public on orcid.org is returned. ToProt never writes to ORCID. With ORCID_CLIENT_ID and _SECRET set, a
// /read-public token is used (ORCID's recommended way); without them the API is read without a token, which ORCID also allows.

const pubBase = () => (process.env.ORCID_SANDBOX === "1" ? "https://pub.sandbox.orcid.org/v3.0" : "https://pub.orcid.org/v3.0");

let token: { value: string; until: number } | null = null;

async function readPublicToken(fetcher: typeof fetch): Promise<string | null> {
  if (!orcidConfigured()) return null;
  if (token && token.until > Date.now()) return token.value;
  try {
    const res = await fetcher(`${orcidBase()}/oauth/token`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: process.env.ORCID_CLIENT_ID ?? "", client_secret: process.env.ORCID_CLIENT_SECRET ?? "", grant_type: "client_credentials", scope: "/read-public" }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== "string") return null;
    // These tokens last for years; check again after a day all the same.
    token = { value: body.access_token, until: Date.now() + Math.min(Number(body.expires_in) || 86_400, 86_400) * 1000 };
    return token.value;
  } catch { return null; }
}

/** The public record for an iD, or null when ORCID has no such record. Throws when ORCID cannot be reached. */
export async function fetchPublicRecord(orcid: string, fetcher: typeof fetch = fetch): Promise<unknown | null> {
  if (!isValidOrcid(orcid)) return null;
  const bearer = await readPublicToken(fetcher);
  const res = await fetcher(`${pubBase()}/${orcid}/record`, {
    headers: { Accept: "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (res.status === 404 || res.status === 409 || res.status === 410) return null;
  if (!res.ok) throw new Error(`ORCID answered ${res.status}.`);
  return res.json();
}

type J = Record<string, unknown>;
const obj = (v: unknown): J | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as J) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** ORCID wraps most strings as {"value": "..."}. */
const val = (v: unknown): string | null => {
  const s = typeof v === "string" ? v : typeof obj(v)?.value === "string" ? (obj(v)!.value as string) : null;
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t : null;
};
const at = (o: unknown, ...path: string[]): unknown => path.reduce<unknown>((cur, k) => obj(cur)?.[k], o);

const COUNTRY = new Map(COUNTRY_NAMES.map(([c, n]) => [c, n]));

export type PublicPerson = { orcid: string; name: string | null; affiliation: string | null };

/** The name to print (the "published name" if set, else given and family names) and the current employer. */
export function parsePerson(orcid: string, record: unknown): PublicPerson {
  const name = at(record, "person", "name");
  const credit = val(at(name, "credit-name"));
  const given = val(at(name, "given-names")), family = val(at(name, "family-name"));
  const full = credit ?? ([given, family].filter(Boolean).join(" ") || null);
  return { orcid, name: full, affiliation: currentAffiliation(at(record, "activities-summary", "employments")) };
}

/** The first email the researcher made public on ORCID and ORCID has verified, or null (most records show none). */
export function publicVerifiedEmail(record: unknown): string | null {
  for (const e of arr(at(record, "person", "emails", "email"))) {
    const o = obj(e);
    const email = typeof o?.email === "string" ? o.email.trim().toLowerCase() : "";
    const visible = typeof o?.visibility !== "string" || o.visibility.toLowerCase() === "public";
    if (o?.verified === true && visible && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254) return email;
  }
  return null;
}

type Emp = { org: string; dept: string | null; city: string | null; country: string | null; start: number; ended: boolean };

function currentAffiliation(employments: unknown): string | null {
  const list: Emp[] = [];
  for (const g of arr(obj(employments)?.["affiliation-group"])) {
    for (const s of arr(obj(g)?.summaries)) {
      const e = obj(obj(s)?.["employment-summary"]);
      const org = val(at(e, "organization", "name"));
      if (!e || !org) continue;
      const y = Number(val(at(e, "start-date", "year")) ?? 0), m = Number(val(at(e, "start-date", "month")) ?? 0);
      list.push({
        org, dept: val(e["department-name"]),
        city: val(at(e, "organization", "address", "city")),
        country: val(at(e, "organization", "address", "country")),
        start: y * 100 + m, ended: !!obj(e["end-date"]),
      });
    }
  }
  const pick = list.filter((e) => !e.ended).sort((a, b) => b.start - a.start)[0];
  if (!pick) return null;
  const country = pick.country ? COUNTRY.get(pick.country.toUpperCase()) ?? pick.country : null;
  return [pick.dept, pick.org, pick.city, country].filter(Boolean).join(", ").slice(0, 300);
}

export type PublicWork = { putCode: string; title: string; year: number | null; journal: string | null; doi: string | null; pmid: string | null; type: string | null };

const cleanDoi = (s: string | null) => {
  const m = s?.trim().match(/10\.\d{4,9}\/\S+/);
  return m ? m[0].replace(/[.,;]+$/, "").toLowerCase() : null;
};

/** The researcher's public works, one per group (ORCID groups copies of the same work), newest first. */
export function parseWorks(record: unknown): PublicWork[] {
  const out: PublicWork[] = [];
  for (const g of arr(at(record, "activities-summary", "works", "group"))) {
    const ws = arr(obj(g)?.["work-summary"]).map(obj).filter((w): w is J => !!w);
    const w = ws[0];
    const title = w ? val(at(w, "title", "title")) : null;
    if (!w || !title) continue;
    let doi: string | null = null, pmid: string | null = null;
    const ids = [...arr(at(g, "external-ids", "external-id")), ...ws.flatMap((x) => arr(at(x, "external-ids", "external-id")))];
    for (const id of ids) {
      const o = obj(id);
      const type = typeof o?.["external-id-type"] === "string" ? (o["external-id-type"] as string).toLowerCase() : "";
      const rel = typeof o?.["external-id-relationship"] === "string" ? (o["external-id-relationship"] as string).toLowerCase() : "self";
      if (rel !== "self") continue;
      const v = val(o?.["external-id-normalized"]) ?? val(o?.["external-id-value"]);
      if (type === "doi" && !doi) doi = cleanDoi(v);
      if (type === "pmid" && !pmid && v && /^\d{1,9}$/.test(v)) pmid = v;
    }
    const year = Number(val(at(w, "publication-date", "year")) ?? NaN);
    out.push({
      putCode: String(w["put-code"] ?? out.length), title: title.slice(0, 500),
      year: Number.isInteger(year) && year > 1800 && year < 2200 ? year : null,
      journal: val(w["journal-title"]), doi, pmid, type: typeof w.type === "string" ? w.type : null,
    });
  }
  return out.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}
