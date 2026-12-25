import { isValidOrcid } from "@/lib/orcid/orcid";
// Page layout for exported manuscripts. Universities set their own thesis formats, so these are choices, not a house style:
// the defaults match ToProt's export before these settings existed.

export const FONTS = ["Times New Roman", "Arial", "Calibri", "Cambria", "Georgia"] as const;
export type FontName = (typeof FONTS)[number];

export type TitlePage = {
  /** The author's name as it should appear. */
  author?: string;
  /** A student's registration number, under their name. */
  registration?: string;
  /** For example "A dissertation submitted in partial fulfilment of the requirements for the award of ...". */
  statement?: string;
  /** One or more lines, for example the university, college and department. */
  institution?: string;
  /** One or more lines, for example "SUPERVISORS", then each name with their qualifications. */
  supervisors?: string;
  date?: string;
  /** The author's ORCID iD, shown under their name: their linked iD, or one they typed and filled from ORCID. */
  orcid?: string;
  /** The author's department and institution as it should appear under their name. */
  affiliation?: string;
  /** Other authors, in order, each added by ORCID iD (name and affiliation filled from orcid.org) or typed. */
  coAuthors?: CoAuthor[];
};

export type CoAuthor = { name: string; orcid?: string; affiliation?: string };
export const MAX_CO_AUTHORS = 30;

export type Layout = {
  font: FontName;
  size: 11 | 12;
  lineSpacing: 1 | 1.5 | 2;
  /** default: 2.5 cm top and bottom, 2.2 cm sides. normal: 2.54 cm all round. binding: 3.81 cm left for binding, 2.54 cm elsewhere. */
  margins: "default" | "normal" | "binding";
  justify: boolean;
  /** A table of contents built by Word from the headings (Word asks to update fields when the file opens). Word only. */
  toc: boolean;
  /** Lists of tables and of figures after the table of contents, built by Word from the numbered captions. Word only. */
  lot?: boolean;
  lof?: boolean;
  titlePage: TitlePage | null;
};

export const DEFAULT_LAYOUT: Layout = { font: "Times New Roman", size: 12, lineSpacing: 1.5, margins: "default", justify: false, toc: false, titlePage: null };

/** Margins in twentieths of a point (twips): 567 per centimetre. */
export const MARGINS: Record<Layout["margins"], { top: number; bottom: number; left: number; right: number }> = {
  default: { top: 1418, bottom: 1418, left: 1247, right: 1247 },
  normal: { top: 1440, bottom: 1440, left: 1440, right: 1440 },
  binding: { top: 1440, bottom: 1440, left: 2160, right: 1440 },
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Text that keeps its line breaks (at most 12 lines), with spaces inside each line tidied and empty lines dropped. */
const multi = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 12).join("\n").slice(0, max) : "";
/** A title page field as its lines. */
export const titleLines = (v: string | undefined): string[] => (v ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

function cleanCoAuthors(list: unknown[]): CoAuthor[] {
  return list.slice(0, MAX_CO_AUTHORS).flatMap((v) => {
    const o = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
    const name = str(o.name, 200), affiliation = str(o.affiliation, 300);
    const orcid = typeof o.orcid === "string" && isValidOrcid(o.orcid) ? o.orcid : undefined;
    // A row left empty while being typed is kept, so the field does not vanish under the researcher's fingers.
    return [{ name, ...(orcid ? { orcid } : {}), ...(affiliation ? { affiliation } : {}) }];
  });
}

/** Everyone on the title page, the author first, leaving out rows with no name. */
export function titlePageAuthors(tp: TitlePage): CoAuthor[] {
  const first: CoAuthor[] = tp.author ? [{ name: tp.author, orcid: tp.orcid, affiliation: tp.affiliation }] : [];
  return [...first, ...(tp.coAuthors ?? []).filter((a) => a.name.trim())];
}

/** Reads a saved or sent layout, keeping only valid values; anything else falls back to the default. */
export function cleanLayout(input: unknown): Layout {
  const o = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const tp = (typeof o.titlePage === "object" && o.titlePage !== null ? o.titlePage : null) as Record<string, unknown> | null;
  const titlePage = tp ? {
    author: str(tp.author, 200), statement: str(tp.statement, 500), institution: multi(tp.institution, 600), supervisors: multi(tp.supervisors, 800), date: str(tp.date, 60),
    ...(str(tp.registration, 80) ? { registration: str(tp.registration, 80) } : {}),
    ...(typeof tp.orcid === "string" && isValidOrcid(tp.orcid) ? { orcid: tp.orcid } : {}),
    ...(str(tp.affiliation, 300) ? { affiliation: str(tp.affiliation, 300) } : {}),
    ...(Array.isArray(tp.coAuthors) && tp.coAuthors.length ? { coAuthors: cleanCoAuthors(tp.coAuthors) } : {}),
  } : null;
  return {
    font: (FONTS as readonly string[]).includes(o.font as string) ? (o.font as FontName) : DEFAULT_LAYOUT.font,
    size: o.size === 11 || o.size === 12 ? o.size : DEFAULT_LAYOUT.size,
    lineSpacing: o.lineSpacing === 1 || o.lineSpacing === 1.5 || o.lineSpacing === 2 ? o.lineSpacing : DEFAULT_LAYOUT.lineSpacing,
    margins: o.margins === "normal" || o.margins === "binding" || o.margins === "default" ? o.margins : DEFAULT_LAYOUT.margins,
    justify: o.justify === true,
    toc: o.toc === true,
    ...(o.lot === true ? { lot: true } : {}),
    ...(o.lof === true ? { lof: true } : {}),
    titlePage,
  };
}
