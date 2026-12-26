import { parseBibtex } from "./bibtex";
import { parseEndnoteXml } from "./endnote";
import { parseEnw } from "./enw";
import { parseRis } from "./ris";
import type { ParsedFile, Ref } from "./model";

/** File types the reference importers take (Mendeley, Zotero, EndNote and database exports). */
export const REFERENCE_FILE_ACCEPT = ".ris,.txt,.bib,.xml,.enw";
/** The most references read from one file: database exports for a large review run to tens of thousands. */
export const MAX_IMPORT = 50_000;

export type FileItem = { ref: Ref; tags: string[]; folder?: string };
export type FileImport = { items: FileItem[]; warnings: string[]; folders: string[] };

/**
 * Reads a reference file by its name and contents: RIS (.ris, .txt), BibTeX (.bib), EndNote XML (.xml) or EndNote tagged (.enw).
 * Each item carries the first folder the file gives for it (BibTeX from Mendeley Desktop or JabRef), so it can be filed in a
 * collection of that name. Returns an error when nothing could be read.
 */
export function parseReferenceFile(fileName: string, content: string): FileImport | { error: string } {
  const name = fileName.toLowerCase();
  // PubMed's "PubMed" format (MEDLINE tags, PMID- on each record) is not RIS: read as RIS it becomes one reference holding every paper.
  if (/^PMID- /m.test(content) && !/^TY {2}-/m.test(content)) {
    return { error: "This is a PubMed-format (MEDLINE) file, which ToProt cannot read. Import it into Zotero, Mendeley or EndNote and export it from there as RIS (.ris), then import that file." };
  }
  const isEnw = name.endsWith(".enw") || (/^%0 /m.test(content) && !/^TY {2}-/m.test(content));
  const parsed: ParsedFile = name.endsWith(".bib") ? parseBibtex(content) : name.endsWith(".xml") ? parseEndnoteXml(content) : isEnw ? parseEnw(content) : parseRis(content);
  if (!parsed.refs.length) return { error: parsed.warnings[0] ?? "No references were found in that file. Supported files: RIS, BibTeX, EndNote XML and EndNote .enw." };
  const kept = parsed.refs.slice(0, MAX_IMPORT);
  let inSeveral = 0;
  const items: FileItem[] = kept.map((ref, i) => {
    const f = parsed.folders?.[i] ?? [];
    if (f.length > 1) inSeveral++;
    return f.length ? { ref, tags: [], folder: f[0] } : { ref, tags: [] };
  });
  const folders = [...new Set(items.map((i) => i.folder).filter((f): f is string => !!f))];
  const warnings: string[] = [];
  if (parsed.refs.length > MAX_IMPORT) warnings.push(`Only the first ${MAX_IMPORT.toLocaleString("en-GB")} references will be imported. Import the rest in a second file.`);
  const local = parsed.localFiles ?? 0;
  if (local) warnings.push(`${local} reference${local === 1 ? " has" : "s have"} a PDF attached in your reference manager. Export files only say where each PDF is on your computer, so add the PDFs to your PDF library and file them under the project.`);
  if (inSeveral) warnings.push(`${inSeveral} reference${inSeveral === 1 ? " is" : "s are"} in more than one folder; each goes into the first folder listed.`);
  warnings.push(...parsed.warnings.slice(0, 3));
  return { items, warnings, folders };
}
