/**
 * Where a project reference came from. The database checks this list (study_references_source_check, last widened in
 * 20270322090000_reference_source_clinicaltrials.sql), so every value written to study_references.source must be one of these.
 */
export const REFERENCE_SOURCES = ["manual", "crossref", "pubmed", "openalex", "europepmc", "semanticscholar", "import", "zotero", "clinicaltrials"] as const;
export type ReferenceSource = (typeof REFERENCE_SOURCES)[number];

export const REFERENCE_SOURCE_LABEL: Record<ReferenceSource, string> = {
  manual: "Typed in", crossref: "Crossref", pubmed: "PubMed", openalex: "OpenAlex", europepmc: "Europe PMC",
  semanticscholar: "Semantic Scholar", import: "Imported file", zotero: "Zotero", clinicaltrials: "ClinicalTrials.gov",
};

export const isReferenceSource = (s: unknown): s is ReferenceSource => typeof s === "string" && (REFERENCE_SOURCES as readonly string[]).includes(s);

/** A source the database accepts: the one given when it is known, otherwise "import", so an unexpected value never stops a save. */
export function referenceSource(s: unknown): ReferenceSource {
  return isReferenceSource(s) ? s : "import";
}

type DbError = { message?: string; code?: string } | null | undefined;

/** True when the database refused a reference only because of its source (the source list SQL has not been run yet). */
export function isSourceCheckError(error: DbError): boolean {
  return !!error && /study_references_source_check/.test(error.message ?? "");
}

/** A plain reason for a reference that could not be saved, instead of the database's own wording. */
export function referenceSaveError(error: DbError): string {
  if (!error) return "The reference could not be saved. Try again.";
  const m = error.message ?? "";
  if (error.code === "23505" || /duplicate key/i.test(m)) return "The same reference is already in this project.";
  if (error.code === "42501" || /row-level security|permission denied/i.test(m)) return "You can no longer edit this project's references.";
  if (error.code === "23514" || /violates check constraint/i.test(m)) return "Some details were not in a form the project's References accept.";
  if (/fetch failed|network|timeout/i.test(m)) return "The connection dropped. Try again.";
  return "The reference could not be saved. Try again.";
}
