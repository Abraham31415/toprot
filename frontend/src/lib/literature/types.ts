import type { Person, RefType } from "../refs/model";

export type LitSource = "openalex" | "pubmed" | "crossref" | "europepmc" | "semanticscholar";
/** A search of one source, or of several at once. */
export type SearchSource = LitSource | "all";

type SourceInfo = { name: string; blurb: string; url: string; filters: { openAccess: boolean; articleType: boolean; studyType: boolean; journal: boolean; sort: boolean; cited: boolean; newest: boolean } };

export const SOURCE_INFO: Record<LitSource, SourceInfo> = {
  openalex: { name: "OpenAlex", blurb: "Open index of scholarly works across all fields.", url: "https://openalex.org", filters: { openAccess: true, articleType: true, studyType: false, journal: true, sort: true, cited: true, newest: true } },
  pubmed: { name: "PubMed", blurb: "Biomedical literature from the US National Library of Medicine.", url: "https://pubmed.ncbi.nlm.nih.gov", filters: { openAccess: true, articleType: false, studyType: true, journal: true, sort: true, cited: false, newest: true } },
  europepmc: { name: "Europe PMC", blurb: "PubMed, PubMed Central and preprints in one index. Keywords are searched in titles and abstracts, and in full texts if you choose.", url: "https://europepmc.org", filters: { openAccess: true, articleType: false, studyType: false, journal: true, sort: true, cited: true, newest: true } },
  semanticscholar: { name: "Semantic Scholar", blurb: "Open index from the Allen Institute for AI, across all fields, ranked by relevance.", url: "https://www.semanticscholar.org", filters: { openAccess: true, articleType: false, studyType: false, journal: false, sort: false, cited: false, newest: false } },
  crossref: { name: "Crossref", blurb: "DOI registration agency with publisher-deposited metadata. It ranks by bibliographic similarity, so it is best for finding a known paper and weaker for topic searches.", url: "https://www.crossref.org", filters: { openAccess: false, articleType: true, studyType: false, journal: true, sort: true, cited: true, newest: true } },
};

/** The order sources are offered in, and the ones searched together by default. Crossref is left out of a combined search by default because its topic ranking is loose. */
export const SOURCE_ORDER: LitSource[] = ["pubmed", "europepmc", "openalex", "semanticscholar", "crossref"];
/**
 * Databases whose search counts every paper that matches any of the words, most relevant first, so their result count is
 * not the number of records the search found (a two-word search reports hundreds of thousands). Their count is left out
 * of a combined total and of the search log.
 */
export const RANKED_ONLY: ReadonlySet<LitSource> = new Set<LitSource>(["semanticscholar", "crossref"]);

/** Whether an outcome is a ranked list rather than a counted search: always for RANKED_ONLY, and for OpenAlex when it matched by meaning. */
export const isRanked = (o: { source: SearchSource; ranked?: boolean }): boolean => !!o.ranked || (o.source !== "all" && RANKED_ONLY.has(o.source));

export const DEFAULT_ALL: LitSource[] = ["pubmed", "europepmc", "openalex", "semanticscholar"];
const WITHOUT_S2: LitSource[] = DEFAULT_ALL.filter((s) => s !== "semanticscholar");

/**
 * The databases a combined search covers when none are ticked. Without a Semantic Scholar key, requests share Semantic
 * Scholar's pool for anonymous callers, which turns away nearly every search, so it is left out unless a key is configured.
 */
export const defaultDbs = (s2Key: boolean): LitSource[] => (s2Key ? DEFAULT_ALL : WITHOUT_S2);

export const ALL_INFO: SourceInfo = {
  name: "All databases",
  blurb: "Searches several databases at once, removes duplicates and shows which databases found each paper.",
  url: "",
  filters: { openAccess: true, articleType: false, studyType: false, journal: true, sort: true, cited: true, newest: true },
};

export const infoFor = (s: SearchSource): SourceInfo => (s === "all" ? ALL_INFO : SOURCE_INFO[s]);

/** One bibliographic record from a source. Fields are present only when the source supplied them. */
export type Work = {
  /** Stable id within a source, for example "openalex:W123" or "pubmed:31234567". */
  id: string;
  source: LitSource;
  type: RefType;
  /** The source's own type label, for example "review" or "journal-article". */
  sourceType?: string;
  title: string;
  authors: Person[];
  /** Total author count when the source truncated the list. */
  authorCount?: number;
  journal?: string;
  year?: number;
  month?: number;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  doi?: string;
  pmid?: string;
  openalexId?: string;
  issn?: string;
  language?: string;
  /** Abstract text only when the source returned one. Never generated. */
  abstract?: string;
  keywords?: string[];
  citedBy?: number;
  /** Where to read the original: the publisher or DOI landing page. */
  landingUrl?: string;
  /** Publication types as labelled by PubMed (for example "Randomized Controlled Trial"). */
  publicationTypes?: string[];
  openAccess?: { isOa: boolean; status?: string; url?: string };
  /** True when the source records the work as retracted (OpenAlex from Retraction Watch; PubMed's "Retracted Publication" type). */
  isRetracted?: boolean;
  /** How many works this one cites, when the source says (OpenAlex). */
  referencesCount?: number;
  /** Europe PMC's own id as "SOURCE:ID", for example "PPR:PPR12345" for a preprint. */
  epmcId?: string;
  /** Semantic Scholar's paper id. */
  s2Id?: string;
  /** In a combined search, every database that returned this paper. */
  foundIn?: LitSource[];
};

export type SortKey = "relevance" | "cited" | "newest";

export type SearchParams = {
  source: LitSource;
  /** PubMed only: a query in PubMed's own syntax (field tags, MeSH, Boolean grouping), sent as typed. Replaces the other text fields. */
  query?: string;
  keywords?: string;
  title?: string;
  author?: string;
  journal?: string;
  doi?: string;
  yearFrom?: number;
  yearTo?: number;
  openAccess?: boolean;
  /** Europe PMC only: match keywords anywhere in the full text, not just in titles and abstracts. */
  fullText?: boolean;
  /** OpenAlex and Crossref work type. */
  articleType?: string;
  /** PubMed publication type filter. */
  studyType?: string;
  /** OpenAlex only: works that cite this OpenAlex work id (forward citation chasing). */
  citing?: string;
  /** OpenAlex only: works that this OpenAlex work id cites, its reference list (backward citation chasing). */
  referencedBy?: string;
  /** OpenAlex only: at least one author's institution is in one of these countries (ISO codes), or "africa" for the continent. */
  countries?: string[];
  /** OpenAlex only: leave out works known to be retracted. */
  excludeRetracted?: boolean;
  sort?: SortKey;
  page?: number;
  pageSize?: number;
};

/** How one database did in a combined search. */
export type SourceOutcome = { source: LitSource; total: number; error?: string; /** The failed request's HTTP status: 429 when the database is limiting requests. */ errorStatus?: number; sentQuery?: string; webUrl?: string; queryTranslation?: string; /** A list ranked by meaning, with no usable count. */ ranked?: boolean; notes: string[] };

export type SearchResult = {
  source: SearchSource;
  /** In a combined search, each database's count, query and any error. */
  perSource?: SourceOutcome[];
  total: number;
  page: number;
  pageSize: number;
  works: Work[];
  /** Plain-language notes about how the query was interpreted, shown to the user. */
  notes: string[];
  /** The query exactly as the source ran it, when the source reports it (PubMed's query translation). */
  queryTranslation?: string;
  /** The query string that was sent, and a link that reruns it on the source's own website, when there is one. */
  sentQuery?: string;
  webUrl?: string;
  /** The words searched when a plain question was typed. */
  searchedAs?: string;
  /** OpenAlex matched the question by meaning: a ranked list with no usable count. */
  ranked?: boolean;
  /** The page was ordered for the project it was searched from. */
  forProject?: boolean;
};

export class LiteratureError extends Error {
  constructor(message: string, public status: number = 502, public retryAfter?: number) {
    super(message);
  }
}

export const ARTICLE_TYPES = {
  openalex: [["article", "Journal article"], ["review", "Review article"], ["preprint", "Preprint"], ["book-chapter", "Book chapter"], ["book", "Book"], ["dissertation", "Thesis"]],
  crossref: [["journal-article", "Journal article"], ["posted-content", "Preprint"], ["book-chapter", "Book chapter"], ["book", "Book"], ["proceedings-article", "Conference paper"], ["dissertation", "Thesis"]],
} as const;

/** PubMed publication types that PubMed assigns itself, so they are reliable as study-type filters. */
export const PUBMED_STUDY_TYPES = [
  ["Randomized Controlled Trial", "Randomized controlled trial"],
  ["Clinical Trial", "Clinical trial"],
  ["Systematic Review", "Systematic review"],
  ["Meta-Analysis", "Meta-analysis"],
  ["Review", "Review"],
  ["Observational Study", "Observational study"],
  ["Case Reports", "Case report"],
  ["Practice Guideline", "Guideline"],
] as const;

/** Author-country filter choices for OpenAlex. Country codes are ISO 3166-1 alpha-2. */
export const COUNTRY_FILTERS: [string, string, string[]][] = [
  ["ug", "Uganda", ["ug"]],
  ["eac", "East African Community", ["ug", "ke", "tz", "rw", "bi", "ss", "cd", "so"]],
  ["ke", "Kenya", ["ke"]],
  ["tz", "Tanzania", ["tz"]],
  ["rw", "Rwanda", ["rw"]],
  ["et", "Ethiopia", ["et"]],
  ["ng", "Nigeria", ["ng"]],
  ["za", "South Africa", ["za"]],
  ["africa", "Africa (any country)", ["africa"]],
];
export const OPENALEX_ID = /^W\d{1,12}$/;

export const clampPage = (n: unknown, min: number, max: number, dflt: number) => {
  const v = typeof n === "number" ? n : parseInt(String(n ?? ""), 10);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v))) : dflt;
};
