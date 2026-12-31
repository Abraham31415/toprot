import { decodeCodes, normalizeDoi, parsePersonName, stripMarkup } from "../refs/model";
import { PUBMED_STUDY_TYPES, clampPage, type SearchParams, type Work } from "./types";

export const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

/** Remove characters that PubMed treats as query syntax so user text is searched as plain words. */
const plain = (s: string) => s.replace(/["\[\]()*:]/g, " ").replace(/\s+/g, " ").trim();

/** Longest advanced query accepted. PubMed itself takes much longer strings, but a URL has limits. */
export const MAX_ADVANCED_QUERY = 4000;

function balancedParens(s: string): boolean {
  let depth = 0;
  for (const ch of s) {
    if (ch === "(") depth++;
    else if (ch === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Keywords in the simple form. Phrases in double quotes, grouping with parentheses, AND/OR/NOT and truncation with * are kept,
 * so "uganda AND (cataract OR glaucoma)" means what it says. Field tags and anything unbalanced are removed, with a note,
 * because a stray bracket or quote would change the whole query.
 */
export function simpleKeywords(raw: string, notes: string[]): string {
  let s = raw;
  if (/[\[\]:]/.test(s)) {
    // A tag written straight after a word ("cataract[MeSH]") is dropped; other bracketed words are kept as words.
    s = s.replace(/(\S)\[[^\]]*\]/g, "$1 ").replace(/[\[\]:]/g, " ");
    notes.push("Field tags such as [MeSH] or [tiab] are only read in an advanced query, so the brackets were removed from the keywords.");
  }
  if ((s.match(/"/g) ?? []).length % 2 === 1) {
    s = s.replace(/"/g, " ");
    notes.push("A quotation mark was not closed, so the keywords were searched as separate words.");
  }
  if (!balancedParens(s)) {
    s = s.replace(/[()]/g, " ");
    notes.push("The brackets in the keywords did not match, so they were removed. Check how the words are grouped.");
  }
  return s.replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
}

const SORT = { relevance: "relevance", cited: "relevance", newest: "pub_date" } as const;

export function buildTerm(p: SearchParams): { term: string; notes: string[] } {
  const parts: string[] = [];
  const notes: string[] = [];
  const advanced = p.query?.trim().slice(0, MAX_ADVANCED_QUERY);
  if (advanced) {
    // Sent exactly as typed. It is bracketed only when filters are added to it, so its own AND/OR order is kept.
    parts.push(advanced);
  } else {
    const doi = normalizeDoi(p.doi);
    if (p.doi?.trim() && !doi) notes.push("The DOI was not in a recognised form (10.xxxx/...), so it was ignored.");
    if (doi) parts.push(`"${doi}"[AID]`);
    if (p.keywords?.trim()) { const k = simpleKeywords(p.keywords, notes); if (k) parts.push(`(${k})`); }
    if (p.title?.trim()) parts.push(`(${plain(p.title)})[Title]`);
    if (p.author?.trim()) { parts.push(`(${plain(p.author)})[Author]`); notes.push("PubMed author search works best as 'Surname Initials', for example 'Black JA'."); }
    if (p.journal?.trim()) parts.push(`(${plain(p.journal)})[Journal]`);
  }
  if (p.yearFrom || p.yearTo) parts.push(`${p.yearFrom ?? 1000}:${p.yearTo ?? 3000}[dp]`);
  if (p.openAccess) parts.push("free full text[sb]");
  if (p.studyType) {
    const known = PUBMED_STUDY_TYPES.find(([v]) => v === p.studyType);
    if (known) parts.push(`"${known[0]}"[pt]`);
  }
  if (p.sort === "cited") notes.push("PubMed cannot sort by citation count, so results are shown by relevance.");
  if (advanced && parts.length > 1) parts[0] = `(${advanced})`;
  return { term: parts.join(" AND "), notes };
}

export function buildEsearchUrl(p: SearchParams, apiKey?: string): { url: string; term: string; notes: string[] } | null {
  const { term, notes } = buildTerm(p);
  if (!term) return null;
  const size = clampPage(p.pageSize, 1, 25, 20);
  const q = new URLSearchParams({
    db: "pubmed", retmode: "json", term, retmax: String(size), retstart: String((clampPage(p.page, 1, 400, 1) - 1) * size),
    sort: SORT[p.sort ?? "relevance"], tool: "toprot",
  });
  if (apiKey) q.set("api_key", apiKey);
  return { url: `${EUTILS}/esearch.fcgi?${q.toString()}`, term, notes };
}

export const buildEsummaryUrl = (ids: string[], apiKey?: string) => {
  const q = new URLSearchParams({ db: "pubmed", retmode: "json", id: ids.join(","), tool: "toprot" });
  if (apiKey) q.set("api_key", apiKey);
  return `${EUTILS}/esummary.fcgi?${q.toString()}`;
};

export const buildEfetchUrl = (id: string | string[], apiKey?: string) => {
  const q = new URLSearchParams({ db: "pubmed", retmode: "xml", rettype: "abstract", id: Array.isArray(id) ? id.join(",") : id, tool: "toprot" });
  if (apiKey) q.set("api_key", apiKey);
  return `${EUTILS}/efetch.fcgi?${q.toString()}`;
};

type EsearchJson = {
  esearchresult?: {
    count?: string; idlist?: string[]; ERROR?: string; querytranslation?: string;
    errorlist?: { phrasesnotfound?: string[]; fieldsnotfound?: string[] };
    warninglist?: { phrasesignored?: string[]; quotedphrasesnotfound?: string[]; outputmessages?: string[] };
  };
};

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);

export function parseEsearch(json: EsearchJson) {
  const r = json.esearchresult;
  const warnings: string[] = [];
  const notFound = list(r?.errorlist?.phrasesnotfound);
  if (notFound.length) warnings.push(`PubMed found nothing for: ${notFound.join(", ")}. Those terms were left out.`);
  const badFields = list(r?.errorlist?.fieldsnotfound);
  if (badFields.length) warnings.push(`PubMed does not know these field tags: ${badFields.join(", ")}.`);
  const quoted = list(r?.warninglist?.quotedphrasesnotfound);
  if (quoted.length) warnings.push(`No record contains the exact phrase ${quoted.join(", ")}.`);
  const ignored = list(r?.warninglist?.phrasesignored);
  if (ignored.length) warnings.push(`PubMed ignored these common words: ${ignored.join(", ")}.`);
  for (const m of list(r?.warninglist?.outputmessages)) warnings.push(m);
  return {
    total: parseInt(r?.count ?? "0", 10) || 0,
    ids: r?.idlist ?? [],
    error: r?.ERROR,
    translation: r?.querytranslation?.trim() || undefined,
    warnings,
  };
}

/** The same search on the PubMed website, so the user can check or rerun it there. */
export const pubmedWebUrl = (term: string) => `https://pubmed.ncbi.nlm.nih.gov/?${new URLSearchParams({ term }).toString()}`;

type PMDoc = {
  uid?: string; error?: string; title?: string; fulljournalname?: string; source?: string; pubdate?: string; epubdate?: string; volume?: string; issue?: string; pages?: string;
  authors?: { name?: string; authtype?: string }[]; articleids?: { idtype?: string; value?: string }[]; pubtype?: string[]; lang?: string[]; elocationid?: string; issn?: string; essn?: string;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parseDoc(d: PMDoc): Work | null {
  const title = stripMarkup(d.title ?? "");
  if (!d.uid || d.error || !title) return null;
  const ids = d.articleids ?? [];
  const doi = normalizeDoi(ids.find((i) => i.idtype === "doi")?.value) ?? normalizeDoi(/^doi:\s*(\S+)/i.exec(d.elocationid ?? "")?.[1]);
  const pmc = ids.find((i) => i.idtype === "pmc")?.value;
  const dm = /^(\d{4})(?:\s+([A-Za-z]{3}))?/.exec(d.pubdate ?? d.epubdate ?? "");
  const month = dm?.[2] ? MONTHS.indexOf(dm[2].toLowerCase()) + 1 || undefined : undefined;
  return {
    id: `pubmed:${d.uid}`, source: "pubmed", type: "article-journal", sourceType: d.pubtype?.[0], title: title.replace(/\.$/, ""),
    authors: (d.authors ?? []).filter((a) => !a.authtype || a.authtype === "Author").map((a) => parsePersonName(decodeCodes(a.name ?? ""))).filter((p) => p.family || p.literal),
    journal: stripMarkup(d.fulljournalname ?? d.source ?? "") || undefined, year: dm ? parseInt(dm[1], 10) : undefined, month, volume: d.volume || undefined, issue: d.issue || undefined, pages: d.pages || undefined,
    doi, pmid: d.uid, issn: d.issn || d.essn || undefined, language: d.lang?.[0],
    publicationTypes: d.pubtype, landingUrl: `https://pubmed.ncbi.nlm.nih.gov/${d.uid}/`,
    // PubMed marks a free full text copy with a PMC id. That link is an actual full-text location.
    openAccess: pmc ? { isOa: true, status: "pmc", url: `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmc}/` } : undefined,
    isRetracted: d.pubtype?.includes("Retracted Publication") ? true : undefined,
  };
}

export function parseEsummary(json: { result?: Record<string, unknown> & { uids?: string[] } }, orderedIds: string[]): Work[] {
  const r = json.result ?? {};
  return orderedIds.map((id) => parseDoc(r[id] as PMDoc)).filter((x): x is Work => x !== null);
}

/** Abstracts for several records from one efetch response, by PMID. Records without an abstract are left out. */
export function parseEfetchAbstracts(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, block] of xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
    const pmid = /<MedlineCitation[^>]*>\s*<PMID[^>]*>(\d+)<\/PMID>/.exec(block)?.[1];
    const abs = pmid ? parseEfetchAbstract(block) : undefined;
    if (pmid && abs) out[pmid] = abs;
  }
  return out;
}

/**
 * What one efetch record adds to a summary: the abstract, PubMed's publication types, a PubMed Central copy and the retraction
 * flag. The PMC id is read from the article's own id list, which comes before any reference list in the record.
 */
export function parseEfetchRecord(xml: string): { abstract?: string; publicationTypes?: string[]; pmcUrl?: string; isRetracted?: boolean } {
  const types = [...xml.matchAll(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g)].map(([, t]) => stripMarkup(t)).filter(Boolean);
  const ids = /<PubmedData>[\s\S]*?<ArticleIdList>([\s\S]*?)<\/ArticleIdList>/.exec(xml)?.[1] ?? "";
  const pmc = /<ArticleId IdType="pmc">\s*(PMC\d+)\s*<\/ArticleId>/.exec(ids)?.[1];
  return {
    abstract: parseEfetchAbstract(xml),
    publicationTypes: types.length ? types : undefined,
    pmcUrl: pmc ? `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmc}/` : undefined,
    isRetracted: types.includes("Retracted Publication") ? true : undefined,
  };
}

/** Pull the abstract text from an efetch XML record, keeping section labels. Returns undefined when there is none. */
export function parseEfetchAbstract(xml: string): string | undefined {
  const blocks = [...xml.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)];
  if (!blocks.length) return undefined;
  const text = blocks.map(([, attrs, body]) => {
    const label = stripMarkup(/Label="([^"]*)"/.exec(attrs)?.[1] ?? "");
    const t = stripMarkup(body);
    return label ? `${label.charAt(0) + label.slice(1).toLowerCase()}: ${t}` : t;
  }).join("\n");
  return text.trim() || undefined;
}
