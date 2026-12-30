// A source-neutral bibliographic record. Everything that reads or writes references (RIS, BibTeX,
// EndNote XML, CSL, the literature sources and the database) goes through this shape so fields are
// never lost or invented in translation.

export type Person = { family?: string; given?: string; literal?: string };

export type RefType = "article-journal" | "book" | "chapter" | "report" | "thesis" | "paper-conference" | "webpage" | "article" | "other";

export type Ref = {
  type: RefType;
  title: string;
  authors: Person[];
  editors?: Person[];
  journal?: string;
  /** Book title for a chapter, or proceedings title. */
  containerTitle?: string;
  year?: number;
  month?: number;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  doi?: string;
  pmid?: string;
  url?: string;
  abstract?: string;
  keywords?: string[];
  issn?: string;
  /** ISBN-10 or ISBN-13, digits only (and a final X for ISBN-10). */
  isbn?: string;
  /** Edition as the source gives it, such as "9" or "2nd". */
  edition?: string;
  language?: string;
  notes?: string;
};

/**
 * What a file parser returns. `folders[i]` holds the folder (collection) names the file gives for `refs[i]`, when it gives any;
 * `localFiles` counts records that pointed to a PDF on the exporter's own computer (such links are dropped).
 */
export type ParsedFile = { refs: Ref[]; warnings: string[]; folders?: string[][]; localFiles?: number };

const initialsOf = (g: string) => g.split(/[\s.\-]+/).filter(Boolean).map((p) => p[0].toUpperCase());

/** "Smith, John A." / "Smith JA" / "John A. Smith" -> Person. Never invents a given name. */
/** Words that mark a name as an organisation, so it is kept whole instead of split into given and family names. */
const CORPORATE = /\b(organi[sz]ation|association|institute|university|college|committee|ministry|council|society|group|collaborat(?:ion|ive|ors)|network|agency|foundation|department|authority|consortium|commission|federation|hospital|centre|center|board|team|study)\b/i;

export function parsePersonName(raw: string): Person {
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s) return {};
  if (!s.includes(",") && CORPORATE.test(s) && s.split(" ").length >= 2) return { literal: s };
  if (s.includes(",")) {
    const [family, ...rest] = s.split(",");
    const given = rest.join(",").trim();
    return given ? { family: family.trim(), given } : { family: family.trim() };
  }
  const parts = s.split(" ");
  if (parts.length === 1) return { literal: s };
  const last = parts[parts.length - 1];
  // "Smith JA": trailing run of capital letters is initials (PubMed style).
  if (/^[A-Z]{1,4}$/.test(last) && parts.length >= 2) return { family: parts.slice(0, -1).join(" "), given: initialsOf(last.split("").join(" ")).join(" ") };
  // "John A. Smith": last word is the family name.
  return { family: last, given: parts.slice(0, -1).join(" ") };
}

export const personToString = (p: Person): string => p.literal ?? [p.family, p.given].filter(Boolean).join(", ");

/** PubMed-style "Smith JA" for storage in the legacy authors column. */
export function personToLegacy(p: Person): string {
  if (p.literal) return p.literal;
  const initials = p.given ? initialsOf(p.given).join("") : "";
  return [p.family, initials].filter(Boolean).join(" ");
}

export const normalizeDoi = (d: string | undefined | null): string | undefined => {
  if (!d) return undefined;
  const c = d.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").replace(/[\s.,;]+$/, "");
  return /^10\.\d{4,9}\/\S+$/.test(c) ? c.toLowerCase() : undefined;
};

const NAMED_CODES = new Map([["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"], ["nbsp", " "]]);

/**
 * Turns character codes (&#xe9;, &#233;, &amp;) into the characters they stand for, and codes for thin, no-break and other spaces into an
 * ordinary space. The text is read once, so "&amp;#xe9;" gives "&#xe9;". A code for no printable character, or a name not listed above,
 * is left as it is.
 */
export const decodeCodes = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (code, hex?: string, dec?: string, name?: string) => {
  if (name) return NAMED_CODES.get(name) ?? code;
  const n = hex ? parseInt(hex, 16) : Number(dec);
  const printable = n === 9 || n === 10 || n === 13 || (n >= 32 && n < 127) || (n >= 160 && n < 0xd800) || (n > 0xdfff && n <= 0x10ffff);
  return printable ? String.fromCodePoint(n).replace(/\s/, " ") : code;
});

/** A database's text without its tags and character codes, and with one ordinary space for every run of spaces. */
export const stripMarkup = (s: string) => decodeCodes(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** "45-67", "45--67" and "45–67" are one range; keep an e-locator like "e1234" unchanged. */
export const normalizePages = (p: string | undefined) => (p ? p.trim().replace(/\s*(--|—|–|-)\s*/g, "–") : undefined);

/** An ISBN with its hyphens and spaces removed, or undefined if it is not 10 or 13 characters with a valid check digit. */
export function normalizeIsbn(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const c = raw.replace(/^isbn(-1[03])?:?\s*/i, "").replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(c)) {
    const sum = [...c].reduce((s, ch, i) => s + (ch === "X" ? 10 : Number(ch)) * (10 - i), 0);
    return sum % 11 === 0 ? c : undefined;
  }
  if (/^97[89]\d{10}$/.test(c)) {
    const sum = [...c].reduce((s, ch, i) => s + Number(ch) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? c : undefined;
  }
  return undefined;
}

/** An ISSN written without its hyphen (Scopus writes SN  - 00029394), taken only when its check digit is right. Returns it hyphenated. */
function bareIssn(raw: string): string | undefined {
  for (const m of raw.matchAll(/(?<![\dXx-])(\d{7}[\dXx])(?![\dXx-])/g)) {
    const c = m[1].toUpperCase();
    const sum = [...c.slice(0, 7)].reduce((s, ch, i) => s + Number(ch) * (8 - i), 0);
    const check = (11 - (sum % 11)) % 11;
    if ((check === 10 ? "X" : String(check)) === c[7]) return `${c.slice(0, 4)}-${c.slice(4)}`;
  }
  return undefined;
}

/**
 * RIS SN, EndNote %@ and EndNote XML <isbn> hold either an ISSN or one or more ISBNs. Returns the first of each it finds,
 * so a book's ISBN is no longer lost and a journal's ISSN still lands in the ISSN field.
 */
export function splitStandardNumber(raw: string | undefined | null): { issn?: string; isbn?: string } {
  if (!raw) return {};
  const issn = /(?:^|[^\d])(\d{4}-\d{3}[\dXx])(?![\d-])/.exec(raw)?.[1]?.toUpperCase() ?? bareIssn(raw);
  let isbn: string | undefined;
  for (const m of raw.matchAll(/(?<![\dXx-])(97[89](?:[\s-]?\d){10}|\d(?:[\s-]?\d){8}[\s-]?[\dXx])(?![\dXx])/g)) { isbn = normalizeIsbn(m[1]); if (isbn) break; }
  return { ...(issn ? { issn } : {}), ...(isbn ? { isbn } : {}) };
}

/** True for a link to a file on someone's own computer (file:///..., C:\..., /Users/...), which nobody else can open. */
export const isLocalFileLink = (u: string | undefined | null) => !!u && !/^https?:\/\//i.test(u.trim()) && (/^file:/i.test(u.trim()) || /^[A-Za-z]:[\\/]/.test(u.trim()) || /^(\/|~\/|\\\\)/.test(u.trim()) || /\.pdf$/i.test(u.trim()));

export function sanitizeRef(r: Ref): Ref {
  const out: Ref = { ...r, title: stripMarkup(r.title ?? ""), authors: (r.authors ?? []).filter((a) => a.family || a.literal) };
  if (out.journal) out.journal = stripMarkup(out.journal);
  out.doi = normalizeDoi(out.doi);
  if (out.pmid && !/^\d{1,9}$/.test(out.pmid)) out.pmid = undefined;
  out.pages = normalizePages(out.pages);
  // Reference managers often put the path of a PDF on the user's own computer here; nobody else can open that, so it is dropped.
  if (out.url !== undefined) out.url = isLocalFileLink(out.url) ? undefined : out.url.trim() || undefined;
  if (out.isbn !== undefined) out.isbn = normalizeIsbn(out.isbn);
  if (out.edition !== undefined) out.edition = out.edition.trim().slice(0, 40) || undefined;
  if (out.year != null && (!Number.isInteger(out.year) || out.year < 1000 || out.year > 2200)) out.year = undefined;
  if (out.month != null && (!Number.isInteger(out.month) || out.month < 1 || out.month > 12)) out.month = undefined;
  return out;
}
