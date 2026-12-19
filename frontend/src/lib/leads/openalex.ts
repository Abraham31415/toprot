// OpenAlex, the free and open index of research (https://openalex.org), read through its official API. It confirms that a lead is an
// active researcher and supplies their recent works, each with a link, as verified facts. It never supplies contact details.
//
// A record is used without asking only when the lead's ORCID is the record's ORCID. A name search can find namesakes, so its
// candidates are shown to an administrator, who decides whether one is the same person. OPENALEX_API_KEY (free, from an OpenAlex
// account) raises the daily allowance; without it the API still answers, with a small allowance.

const API = "https://api.openalex.org";

export type Institution = { name: string; country: string | null };
export type Author = { id: string; name: string; orcid: string | null; works: number; institutions: Institution[] };
export type Work = { title: string; year: number | null; url: string };
export type Lookup<T> = { status: "ok"; value: T } | { status: "failed"; error: string };

type Deps = { fetch?: typeof fetch; env?: Record<string, string | undefined> };

const ORCID = /(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i;
export const orcidOf = (url: string | null | undefined): string | null => (url && /orcid\.org\//i.test(url) ? url.match(ORCID)?.[1]?.toUpperCase() ?? null : null);
export const shortId = (id: unknown): string | null => { const m = typeof id === "string" ? id.match(/(A\d{4,15})$/) : null; return m ? m[1] : null; };

async function get(path: string, deps: Deps): Promise<Lookup<unknown>> {
  const key = (deps.env ?? process.env).OPENALEX_API_KEY?.trim();
  try {
    const res = await (deps.fetch ?? fetch)(`${API}${path}`, {
      headers: { Accept: "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      signal: AbortSignal.timeout(10_000), cache: "no-store",
    });
    if (res.status === 404) return { status: "ok", value: null };
    if (res.status === 429) return { status: "failed", error: "OpenAlex's daily or per-second allowance is used up. Try again later, or add OPENALEX_API_KEY." };
    if (!res.ok) return { status: "failed", error: `OpenAlex responded ${res.status}` };
    return { status: "ok", value: await res.json() };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 160) : "Network error" };
  }
}

function toAuthor(x: unknown): Author | null {
  const a = x as { id?: unknown; display_name?: unknown; orcid?: unknown; works_count?: unknown; last_known_institutions?: { display_name?: unknown; country_code?: unknown }[] } | null;
  const id = shortId(a?.id);
  if (!a || !id || typeof a.display_name !== "string") return null;
  return {
    id, name: a.display_name.slice(0, 200), orcid: orcidOf(typeof a.orcid === "string" ? a.orcid : null),
    works: typeof a.works_count === "number" && a.works_count >= 0 ? Math.floor(a.works_count) : 0,
    institutions: (Array.isArray(a.last_known_institutions) ? a.last_known_institutions : [])
      .filter((i) => typeof i?.display_name === "string").slice(0, 3)
      .map((i) => ({ name: String(i.display_name).slice(0, 300), country: typeof i.country_code === "string" ? i.country_code.toUpperCase().slice(0, 2) : null })),
  };
}

const FIELDS = "id,display_name,orcid,works_count,last_known_institutions";

/** The author record that carries this ORCID, or null. */
export async function authorByOrcid(orcid: string, deps: Deps = {}): Promise<Lookup<Author | null>> {
  if (!ORCID.test(orcid)) return { status: "ok", value: null };
  const r = await get(`/authors/orcid:${encodeURIComponent(orcid.toUpperCase())}?select=${FIELDS}`, deps);
  if (r.status !== "ok") return r;
  const a = toAuthor(r.value);
  return { status: "ok", value: a && a.orcid === orcid.toUpperCase() ? a : null };
}

export async function authorById(id: string, deps: Deps = {}): Promise<Lookup<Author | null>> {
  if (!/^A\d{4,15}$/.test(id)) return { status: "ok", value: null };
  const r = await get(`/authors/${id}?select=${FIELDS}`, deps);
  return r.status === "ok" ? { status: "ok", value: toAuthor(r.value) } : r;
}

const words = (s: string) => new Set(s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["the", "and", "university", "of", "for"].includes(w)));

/** How well a candidate's institution matches the lead's: "match" when they share a distinctive word, "country" when only the country matches. */
export function institutionFit(a: Author, institution: string | null, country: string | null): "match" | "country" | "none" {
  const mine = words(institution ?? "");
  if (mine.size && a.institutions.some((i) => [...words(i.name)].some((w) => mine.has(w)))) return "match";
  if (country && a.institutions.some((i) => i.country === country.toUpperCase())) return "country";
  return "none";
}

/** People named like the lead, best institution fit first. For an administrator to choose from; never used on its own. */
export async function searchAuthors(name: string, institution: string | null, country: string | null, deps: Deps = {}): Promise<Lookup<(Author & { fit: "match" | "country" | "none" })[]>> {
  const q = name.replace(/[^\p{L}\p{M}' .-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.split(" ").length < 2) return { status: "ok", value: [] };
  const r = await get(`/authors?search=${encodeURIComponent(q)}&per_page=10&select=${FIELDS}`, deps);
  if (r.status !== "ok") return r;
  const rank = { match: 0, country: 1, none: 2 } as const;
  const list = ((r.value as { results?: unknown[] } | null)?.results ?? []).map(toAuthor).filter((a): a is Author => !!a)
    .map((a) => ({ ...a, fit: institutionFit(a, institution, country) }))
    .sort((x, y) => rank[x.fit] - rank[y.fit] || y.works - x.works);
  return { status: "ok", value: list.slice(0, 5) };
}

/** The author's most recent works (up to `n`), each with a link: its DOI, else its landing page, else its OpenAlex page. */
export async function recentWorks(authorId: string, n = 3, deps: Deps = {}): Promise<Lookup<Work[]>> {
  if (!/^A\d{4,15}$/.test(authorId)) return { status: "ok", value: [] };
  const r = await get(`/works?filter=authorships.author.id:${authorId}&sort=publication_date:desc&per_page=${Math.min(Math.max(n, 1), 10)}&select=id,doi,display_name,publication_year,primary_location`, deps);
  if (r.status !== "ok") return r;
  const works = ((r.value as { results?: unknown[] } | null)?.results ?? []).map((x) => {
    const w = x as { id?: unknown; doi?: unknown; display_name?: unknown; publication_year?: unknown; primary_location?: { landing_page_url?: unknown } | null };
    const link = [w.doi, w.primary_location?.landing_page_url, w.id].find((u): u is string => typeof u === "string" && /^https:\/\/[^\s<>"]+$/.test(u) && u.length <= 1000);
    if (typeof w.display_name !== "string" || !w.display_name.trim() || !link) return null;
    return { title: w.display_name.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 400), year: typeof w.publication_year === "number" ? w.publication_year : null, url: link };
  }).filter((w): w is Work => !!w);
  return { status: "ok", value: works };
}

/** Verified facts for the lead from an author record and their recent works. */
export function factsFrom(works: Work[]): { category: "publication"; text: string; source_url: string }[] {
  return works.map((w) => ({ category: "publication" as const, text: `${w.title}${w.year ? ` (${w.year})` : ""}`.slice(0, 500), source_url: w.url }));
}
