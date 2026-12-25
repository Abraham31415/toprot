// The protocol's front matter: the title page details, declaration, approval page, abstract, list of abbreviations and operational
// definitions, as a Makerere MMed proposal and most university proposals have them. Stored in protocol_versions.front_matter
// (20270316090000). The full protocol document places each part under its own heading, and the title page goes into the document's
// layout for Word and PDF. Parts left empty are left out of the document; nothing is filled with placeholder text.

export type Supervisor = { name: string; qualifications?: string };
export type Abbreviation = { short: string; meaning: string };
export type Definition = { term: string; definition: string };

export type FrontMatter = {
  /** The student's registration number, shown on the title page under their name. */
  registration_number?: string;
  /** For example "A research proposal submitted to ... in partial fulfilment of the requirements for the award of ...". */
  statement?: string;
  /** The university, college and department, one per line, as they appear at the top of the title page. */
  institution?: string;
  /** The month and year on the title page, for example "October 2026". */
  date?: string;
  supervisors?: Supervisor[];
  declaration?: string;
  abstract?: string;
  abbreviations?: Abbreviation[];
  definitions?: Definition[];
};

export const MAX_SUPERVISORS = 6;
export const MAX_ABBREVIATIONS = 150;
export const MAX_DEFINITIONS = 80;

const one = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Text that keeps its line breaks and paragraphs, with spaces inside each line tidied. */
const lines = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";

function rows<T>(raw: unknown, max: number, pick: (r: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const x = pick(r as Record<string, unknown>);
    if (x) out.push(x);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * The stored front matter as a clean object, keeping only known keys. With `keepEmpty`, rows still being typed (a supervisor with no
 * name yet) are kept, so the form does not drop them under the researcher's fingers; without it, only rows with something in them.
 */
export function cleanFrontMatter(raw: unknown, keepEmpty = false): FrontMatter {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: FrontMatter = {};
  const reg = one(r.registration_number, 80), statement = lines(r.statement, 600), institution = lines(r.institution, 600), date = one(r.date, 60);
  if (reg) out.registration_number = reg;
  if (statement) out.statement = statement;
  if (institution) out.institution = institution;
  if (date) out.date = date;
  const supervisors = rows(r.supervisors, MAX_SUPERVISORS, (x) => {
    const name = one(x.name, 200), qualifications = one(x.qualifications, 300);
    if (!name && !qualifications && !keepEmpty) return null;
    return qualifications ? { name, qualifications } : { name };
  });
  if (supervisors.length) out.supervisors = supervisors;
  const declaration = lines(r.declaration, 5000), abstract = lines(r.abstract, 10000);
  if (declaration) out.declaration = declaration;
  if (abstract) out.abstract = abstract;
  const abbreviations = rows(r.abbreviations, MAX_ABBREVIATIONS, (x) => {
    const short = one(x.short, 40), meaning = one(x.meaning, 300);
    return short || meaning || keepEmpty ? { short, meaning } : null;
  });
  if (abbreviations.length) out.abbreviations = abbreviations;
  const definitions = rows(r.definitions, MAX_DEFINITIONS, (x) => {
    const term = one(x.term, 200), definition = lines(x.definition, 2000);
    return term || definition || keepEmpty ? { term, definition } : null;
  });
  if (definitions.length) out.definitions = definitions;
  return out;
}

/** A declaration in the usual words, for the researcher to change as their university words it. */
export function standardDeclaration(name: string | null | undefined, kind = "research proposal"): string {
  const who = (name ?? "").trim() || "I";
  const start = who === "I" ? "I" : `I, ${who},`;
  return `${start} declare that this ${kind} is my original work and has not been submitted for any other degree award to any other university or institution of higher learning.`;
}

/** The supervisors as title page lines: a heading, then each name with their qualifications under it. Empty when none is named. */
export function supervisorLines(fm: FrontMatter): string[] {
  const named = (fm.supervisors ?? []).filter((s) => s.name);
  if (!named.length) return [];
  return [named.length === 1 ? "SUPERVISOR" : "SUPERVISORS", ...named.flatMap((s) => [s.name, ...(s.qualifications ? [`(${s.qualifications})`] : [])])];
}

/** Abbreviations in alphabetical order, as a list of abbreviations is usually set out. Rows missing either part are left out. */
export function sortedAbbreviations(fm: FrontMatter): Abbreviation[] {
  return (fm.abbreviations ?? []).filter((a) => a.short && a.meaning).sort((a, b) => a.short.localeCompare(b.short, "en", { sensitivity: "base" }));
}

/**
 * Operational definitions to start from: each variable's name with its description, for variables that have one and are not yet
 * defined. The researcher edits them; nothing is added without their tap.
 */
export function definitionsFromVariables(fm: FrontMatter, variables: { variable_name: string; description?: string | null; role?: string }[]): Definition[] {
  const have = new Set((fm.definitions ?? []).map((d) => d.term.trim().toLowerCase()));
  return variables
    .filter((v) => v.role !== "identifier" && v.variable_name.trim() && (v.description ?? "").trim() && !have.has(v.variable_name.trim().toLowerCase()))
    .map((v) => ({ term: v.variable_name.trim(), definition: (v.description ?? "").trim() }));
}
