import { normalizeDoi, normalizeIsbn, splitStandardNumber, type Person, type Ref, type RefType } from "./model";
import type { ZoteroData } from "./zotero";

// Turning a ToProt reference into Zotero item fields for sending back (plan PR 35). Zotero refuses fields an item type does not have,
// so each type sends only its own fields; a DOI on a type without a DOI field, and the PubMed ID, go in Extra the way Zotero
// itself records them ("DOI: ..." and "PMID: ..." lines), keeping every other line of Extra.

const TYPE_OUT: Record<RefType, string> = {
  "article-journal": "journalArticle", article: "newspaperArticle", book: "book", chapter: "bookSection", report: "report", thesis: "thesis",
  "paper-conference": "conferencePaper", webpage: "webpage", other: "document",
};

/** The fields each Zotero item type has, among those ToProt manages. */
const FIELDS: Record<string, string[]> = {
  journalArticle: ["publicationTitle", "volume", "issue", "pages", "DOI", "ISSN"],
  magazineArticle: ["publicationTitle", "volume", "issue", "pages", "ISSN"],
  newspaperArticle: ["publicationTitle", "pages", "ISSN"],
  preprint: ["publisher", "DOI"],
  book: ["publisher", "ISBN", "edition"],
  bookSection: ["bookTitle", "publisher", "pages", "ISBN", "edition"],
  report: ["institution", "pages"],
  thesis: ["university"],
  conferencePaper: ["proceedingsTitle", "publisher", "volume", "pages", "DOI"],
  webpage: [],
  document: ["publisher"],
};
const COMMON = ["title", "creators", "date", "url", "abstractNote", "language", "extra"];

const creator = (p: Person, creatorType: string) => (p.literal ? { creatorType, name: p.literal } : { creatorType, lastName: p.family ?? "", firstName: p.given ?? "" });

/**
 * The ISBN to send. Zotero's own value is kept when ToProt has none (an item read before ISBNs were imported) or when it already
 * holds ToProt's ISBN (Zotero may list several), so a push never wipes ISBNs that ToProt does not show.
 */
function isbnFor(mine: string | undefined, theirs: string | undefined): string {
  if (!mine) return theirs ?? "";
  if (theirs && (normalizeIsbn(theirs) ?? splitStandardNumber(theirs).isbn) === mine) return theirs;
  return mine;
}

/** Extra with its DOI and PMID lines set from the reference and every other line kept. */
export function mergeExtra(extra: string | undefined, doi: string | undefined, pmid: string | undefined, doiInExtra: boolean): string {
  const kept = (extra ?? "").split(/\r?\n/).filter((l) => !/^(PMID|DOI):/i.test(l.trim()) && l.trim() !== "");
  if (doiInExtra && doi) kept.push(`DOI: ${doi}`);
  if (pmid) kept.push(`PMID: ${pmid}`);
  return kept.join("\n");
}

/**
 * Zotero fields for this reference. For an item already in Zotero, pass its current data: its item type is kept and only the fields
 * ToProt manages are set, so notes, tags, collections and fields ToProt does not show are left as they are.
 */
export function refToZotero(ref: Ref, current?: ZoteroData & { collections?: string[] }): Record<string, unknown> {
  const itemType = current?.itemType && FIELDS[current.itemType] ? current.itemType : TYPE_OUT[ref.type] ?? "document";
  const own = new Set([...COMMON, ...FIELDS[itemType]]);
  const doi = normalizeDoi(ref.doi);
  const values: Record<string, unknown> = {
    title: ref.title,
    creators: [...ref.authors.map((p) => creator(p, "author")), ...(ref.editors ?? []).map((p) => creator(p, "editor"))],
    date: ref.year ? (ref.month ? `${ref.year}-${String(ref.month).padStart(2, "0")}` : String(ref.year)) : "",
    url: ref.url ?? "", abstractNote: ref.abstract ?? "", language: ref.language ?? "",
    publicationTitle: ref.journal ?? "", bookTitle: ref.containerTitle ?? "", proceedingsTitle: ref.containerTitle ?? "",
    volume: ref.volume ?? "", issue: ref.issue ?? "", pages: ref.pages ?? "", DOI: doi ?? "", ISSN: ref.issn ?? "",
    publisher: ref.publisher ?? "", institution: ref.publisher ?? "", university: ref.publisher ?? "",
    ISBN: isbnFor(ref.isbn, current?.ISBN), edition: ref.edition ?? current?.edition ?? "",
    extra: mergeExtra(current?.extra, doi, ref.pmid, !own.has("DOI")),
  };
  const out: Record<string, unknown> = { itemType };
  for (const k of own) out[k] = values[k];
  // Keep creator types Zotero has that ToProt does not use (series editor, translator and so on).
  if (current?.creators) out.creators = [...(out.creators as unknown[]), ...current.creators.filter((c) => c.creatorType && c.creatorType !== "author" && c.creatorType !== "editor")];
  return out;
}

/** The fields shown side by side when a reference changed in both places. */
export function compareFields(ref: Ref): { label: string; value: string }[] {
  const people = (ps: Person[]) => ps.map((p) => p.literal ?? [p.family, p.given].filter(Boolean).join(", ")).join("; ");
  return [
    { label: "Title", value: ref.title },
    { label: "Authors", value: people(ref.authors) },
    { label: "Year", value: ref.year ? String(ref.year) : "" },
    { label: "Journal or book", value: ref.journal ?? ref.containerTitle ?? "" },
    { label: "Volume, issue, pages", value: [ref.volume, ref.issue && `(${ref.issue})`, ref.pages].filter(Boolean).join(" ") },
    { label: "DOI", value: ref.doi ?? "" },
    { label: "PubMed ID", value: ref.pmid ?? "" },
  ];
}
