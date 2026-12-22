import { EMAIL, isGenericAddress } from "./import";
import { scoreLead } from "./score";
import type { ImportFact, ImportRow } from "./import";

// Lead engine, stage 6: published authors from Europe PMC's REST API (https://europepmc.org/RestfulWebService).
//
// An author becomes a candidate only when the paper's own record gives their email address inside their affiliation (PubMed puts
// the corresponding author's address there, often as "Electronic address: ..."), and that affiliation names the chosen country.
// Nothing is guessed: no address is built from a name, and authors without a published address are left out. OpenAlex has no
// email addresses, so it is not used here; the OpenAlex step under Checks still adds publication facts to a lead afterwards.

const API = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
const PAGE = 100;
const TIMEOUT_MS = 20_000;

/** How each country is written in affiliations. The first name is also the one shown. */
const COUNTRY_NAMES: Record<string, string[]> = {
  US: ["USA", "United States", "U.S.A."], GB: ["UK", "United Kingdom", "England", "Scotland", "Wales", "Northern Ireland"],
  CA: ["Canada"], AU: ["Australia"], NZ: ["New Zealand"], IE: ["Ireland"], UG: ["Uganda"], KE: ["Kenya"], NG: ["Nigeria"], GH: ["Ghana"],
  ZA: ["South Africa"], IN: ["India"], PK: ["Pakistan"], TZ: ["Tanzania"], RW: ["Rwanda"], ET: ["Ethiopia"], ZM: ["Zambia"], MW: ["Malawi"],
};

export function countryNames(code: string): string[] {
  const c = code.toUpperCase();
  if (COUNTRY_NAMES[c]) return COUNTRY_NAMES[c];
  try { const n = new Intl.DisplayNames(["en"], { type: "region" }).of(c); return n && n !== c ? [n] : []; } catch { return []; }
}

export type FindParams = { country: string; topic: string; sinceYear: number; maxPapers: number };

/** Topic words only: letters, digits, spaces and hyphens, so nothing typed can change the query's meaning. */
export function cleanTopic(t: string): string {
  return t.normalize("NFKC").replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export function buildQuery(p: Pick<FindParams, "country" | "topic" | "sinceYear">): string {
  const names = countryNames(p.country).map((n) => `AFF:"${n}"`);
  const words = cleanTopic(p.topic).split(" ").filter(Boolean).map((w) => `"${w}"`);
  return [`(${names.join(" OR ")})`, words.length ? `(${words.join(" AND ")})` : "", `FIRST_PDATE:[${p.sinceYear}-01-01 TO 3000-12-31]`, "SRC:MED"].filter(Boolean).join(" AND ");
}

// The fields of Europe PMC's "core" result that are read. Anything missing is skipped.
type Affiliation = { affiliation?: string };
type Author = { fullName?: string; firstName?: string; lastName?: string; authorId?: { type?: string; value?: string }; authorAffiliationDetailsList?: { authorAffiliation?: Affiliation[] } };
export type Paper = {
  pmid?: string; doi?: string; title?: string; firstPublicationDate?: string; pubYear?: string;
  journalInfo?: { journal?: { title?: string } }; authorList?: { author?: Author[] };
};

export type Candidate = {
  email: string; full_name: string | null; institution: string | null; country: string; orcid: string | null;
  papers: { title: string; journal: string | null; year: string | null; url: string }[];
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches the country's names as whole words, without mistaking New South Wales for Wales or Northern Ireland for Ireland. */
export function countryPattern(code: string): RegExp {
  const parts = countryNames(code).map((n) => (n === "Wales" ? "(?<!New South )Wales" : n === "Ireland" ? "(?<!Northern )Ireland" : escape(n)));
  return new RegExp(`(?<![\\p{L}])(${parts.join("|") || "(?!)"})(?![\\p{L}])`, "iu");
}

const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function paperUrl(p: Paper): string | null {
  if (p.doi && /^10\.\d{4,9}\/\S+$/.test(p.doi)) return `https://doi.org/${p.doi}`;
  if (p.pmid && /^\d{1,10}$/.test(p.pmid)) return `https://europepmc.org/article/MED/${p.pmid}`;
  return null;
}

/** The affiliation without the address and the "Electronic address" label, cut to the organisation part. */
function institutionOf(aff: string): string | null {
  const t = aff.replace(EMAIL_IN_TEXT, "").replace(/electronic address:?/gi, "").replace(/\s+/g, " ").replace(/[\s.,;]+$/, "").trim();
  return t ? t.slice(0, 300) : null;
}

/** Authors with a published address in the chosen country, one candidate per address, with up to three of their papers. */
export function candidatesFrom(papers: Paper[], country: string): Candidate[] {
  const inCountry = countryPattern(country);
  const out = new Map<string, Candidate>();
  for (const p of papers) {
    const url = paperUrl(p);
    const title = (p.title ?? "").replace(/\s+/g, " ").replace(/\.$/, "").trim();
    if (!url || !title) continue;
    for (const a of p.authorList?.author ?? []) {
      for (const { affiliation } of a.authorAffiliationDetailsList?.authorAffiliation ?? []) {
        if (!affiliation || !inCountry.test(affiliation)) continue;
        // An affiliation that lists more than one address cannot say which one is this author's, so it is skipped.
        const found = affiliation.match(EMAIL_IN_TEXT) ?? [];
        if (found.length !== 1) continue;
        for (const raw of found) {
          const email = raw.toLowerCase().replace(/\.+$/, "");
          if (!EMAIL.test(email) || email.length > 254 || isGenericAddress(email)) continue;
          const c = out.get(email) ?? {
            email, full_name: (a.fullName ?? [a.firstName, a.lastName].filter(Boolean).join(" ")).trim().slice(0, 200) || null,
            institution: institutionOf(affiliation), country: country.toUpperCase(),
            orcid: a.authorId?.type === "ORCID" && /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(a.authorId.value ?? "") ? a.authorId.value! : null, papers: [],
          };
          if (c.papers.length < 3 && !c.papers.some((x) => x.url === url)) {
            c.papers.push({ title: title.slice(0, 400), journal: p.journalInfo?.journal?.title?.slice(0, 200) ?? null, year: p.pubYear ?? p.firstPublicationDate?.slice(0, 4) ?? null, url });
          }
          out.set(email, c);
        }
      }
    }
  }
  return [...out.values()];
}

/**
 * The import row for a candidate. Each paper is a verified fact linked to the paper. The position is "biomedical researcher"
 * because the person is an author of a paper indexed in Europe PMC, the life-sciences literature database; it can be changed
 * on the lead. The basis evidence records where and when the address was found.
 */
export function rowFrom(c: Candidate, foundOn: string): ImportRow {
  const facts: ImportFact[] = c.papers.map((p) => ({
    kind: "verified", category: "publication", source_url: p.url,
    text: `Author of "${p.title}"${p.journal || p.year ? ` (${[p.journal, p.year].filter(Boolean).join(", ")})` : ""}`.slice(0, 500),
  }));
  const base = {
    email: c.email, full_name: c.full_name, institution: c.institution, country: c.country, position: "biomedical_researcher" as const,
    discipline: null, research_interests: null, profile_url: c.orcid ? `https://orcid.org/${c.orcid}` : null, source_ref: c.papers[0]?.url ?? null,
    lawful_basis: "legitimate_interest" as const,
    basis_evidence: `Address published with the author's affiliation in ${c.papers[0]?.url ?? "the paper's record"}, found through Europe PMC on ${foundOn}.`.slice(0, 1000),
    consent_at: null, facts,
  };
  const s = scoreLead({ ...base, source_kind: "api", verification_status: "unverified" });
  return { ...base, score: s.score, score_breakdown: s.breakdown };
}

export type SearchResult = { papers: number; hits: number; candidates: Candidate[] };

/** Reads up to maxPapers matching papers, a page of 100 at a time, and returns the candidates. */
export async function searchEuropePmc(p: FindParams, fetchImpl: typeof fetch = fetch): Promise<SearchResult> {
  const query = buildQuery(p);
  const papers: Paper[] = [];
  let cursor = "*";
  let hits = 0;
  while (papers.length < p.maxPapers) {
    const u = new URL(API);
    u.search = new URLSearchParams({ query, resultType: "core", format: "json", pageSize: String(Math.min(PAGE, p.maxPapers - papers.length)), cursorMark: cursor }).toString();
    const res = await fetchImpl(u, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`europepmc_${res.status}`);
    const j = (await res.json()) as { hitCount?: number; nextCursorMark?: string; resultList?: { result?: Paper[] } };
    hits = j.hitCount ?? hits;
    const page = j.resultList?.result ?? [];
    papers.push(...page);
    if (!page.length || !j.nextCursorMark || j.nextCursorMark === cursor) break;
    cursor = j.nextCursorMark;
  }
  return { papers: papers.length, hits, candidates: candidatesFrom(papers, p.country) };
}
