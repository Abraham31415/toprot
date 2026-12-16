import { normalizeDoi } from "../refs/model";

// Finding a free full text for a paper by its DOI, and opening a paper through the user's own library. The sources already
// report a free copy for many records (OpenAlex's open_access.oa_url, PubMed and Europe PMC's PMC links, Semantic Scholar's
// openAccessPdf; see Work.openAccess). For the rest, Unpaywall is asked by DOI: it lists the legal free copies it knows of,
// on publisher sites and in repositories. Unpaywall asks callers to identify themselves with an email address.

export const UNPAYWALL_BASE = "https://api.unpaywall.org/v2";

/** One legal free copy of a paper. `pdfUrl` is set when the copy is a PDF file rather than a web page. */
export type FreeCopy = { url: string; pdfUrl?: string; host: "publisher" | "repository" | "other"; version?: "submitted" | "accepted" | "published"; license?: string };

type UnpaywallLocation = { url?: string | null; url_for_pdf?: string | null; url_for_landing_page?: string | null; host_type?: string | null; version?: string | null; license?: string | null };
export type UnpaywallResponse = { doi?: string; is_oa?: boolean; best_oa_location?: UnpaywallLocation | null; oa_locations?: UnpaywallLocation[] | null };

export function unpaywallUrl(doi: string, email: string): string {
  return `${UNPAYWALL_BASE}/${encodeURIComponent(doi)}?${new URLSearchParams({ email }).toString()}`;
}

const VERSIONS: Record<string, FreeCopy["version"]> = { submittedVersion: "submitted", acceptedVersion: "accepted", publishedVersion: "published" };
const httpUrl = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  try { const u = new URL(v.trim()); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined; } catch { return undefined; }
};

/** The free copies Unpaywall lists, its best one first, each location once. */
export function parseUnpaywall(json: UnpaywallResponse): FreeCopy[] {
  if (!json?.is_oa) return [];
  const out: FreeCopy[] = [];
  for (const loc of [json.best_oa_location, ...(json.oa_locations ?? [])]) {
    if (!loc) continue;
    const pdfUrl = httpUrl(loc.url_for_pdf);
    const url = httpUrl(loc.url_for_landing_page) ?? pdfUrl ?? httpUrl(loc.url);
    if (!url || out.some((c) => c.url === url && c.pdfUrl === pdfUrl)) continue;
    out.push({
      url, ...(pdfUrl ? { pdfUrl } : {}),
      host: loc.host_type === "publisher" ? "publisher" : loc.host_type === "repository" ? "repository" : "other",
      ...(loc.version && VERSIONS[loc.version] ? { version: VERSIONS[loc.version] } : {}),
      ...(typeof loc.license === "string" && loc.license ? { license: loc.license.slice(0, 40) } : {}),
    });
  }
  return out;
}

/** A short description of a free copy, for a link: "PDF in a repository, accepted manuscript". */
export function copyLabel(c: FreeCopy): string {
  const where = c.host === "publisher" ? "from the publisher" : c.host === "repository" ? "in a repository" : "";
  const version = c.version === "accepted" ? "accepted manuscript" : c.version === "submitted" ? "preprint" : c.version === "published" ? "published version" : "";
  return [[c.pdfUrl ? "PDF" : "Free copy", where].filter(Boolean).join(" "), version].filter(Boolean).join(", ");
}

export class FullTextError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/** Asks Unpaywall for the free copies of a DOI. A DOI Unpaywall does not know has none. */
export async function findFreeCopies(doiInput: string, env: { email?: string; fetch?: typeof fetch; timeoutMs?: number }): Promise<FreeCopy[]> {
  const doi = normalizeDoi(doiInput);
  if (!doi) throw new FullTextError("That is not a valid DOI.", 400);
  if (!env.email) throw new FullTextError("Finding free full texts is not set up on this site.", 503);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), env.timeoutMs ?? 10000);
  let res: Response;
  try {
    res = await (env.fetch ?? fetch)(unpaywallUrl(doi, env.email), { headers: { Accept: "application/json", "User-Agent": "ToProt/1.0 (https://www.toprot.org; research reference tool)" }, signal: ctl.signal, cache: "no-store" });
  } catch (e) {
    throw new FullTextError((e as Error).name === "AbortError" ? "Unpaywall did not respond in time. Try again." : "Could not reach Unpaywall. Try again.", 504);
  } finally { clearTimeout(timer); }
  if (res.status === 404) return [];
  if (res.status === 429) throw new FullTextError("Unpaywall is limiting requests right now. Try again in a minute.", 429);
  if (!res.ok) throw new FullTextError(`Unpaywall returned an error (${res.status}). Try again later.`, 502);
  try { return parseUnpaywall((await res.json()) as UnpaywallResponse); } catch { throw new FullTextError("Unpaywall returned a response that could not be read.", 502); }
}

// ---- Opening a paper through the user's library ----

/**
 * A library link prefix as the user typed it, or null if it is not one: an https address of up to 500 characters. EZproxy
 * prefixes end in "login?url=" (the paper's address is added after it); a prefix may instead contain {url} or {doi}, which
 * are replaced by the paper's DOI link or its bare DOI.
 */
export function cleanProxyPrefix(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 500 || /\s/.test(s)) return null;
  try {
    const u = new URL(s.replace(/\{(url|doi)\}/g, "x"));
    return u.protocol === "https:" && !u.username && !u.password ? s : null;
  } catch { return null; }
}

/** The link that opens a paper through the user's library. */
export function proxiedLink(prefix: string, doiInput: string): string | null {
  const doi = normalizeDoi(doiInput);
  if (!doi || !cleanProxyPrefix(prefix)) return null;
  const target = `https://doi.org/${doi}`;
  if (prefix.includes("{url}") || prefix.includes("{doi}")) return prefix.replace(/\{url\}/g, encodeURIComponent(target)).replace(/\{doi\}/g, doi);
  return `${prefix}${target}`;
}
