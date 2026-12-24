import { isLocalFileLink, normalizeDoi, parsePersonName, sanitizeRef, splitStandardNumber, type ParsedFile, type Ref, type RefType } from "./model";

// EndNote's tagged export (.enw, "EndNote Refer/BibIX"): one field per line as "%X value", records separated by a blank line and
// each starting with %0 (the reference type). Google Scholar and many publisher sites offer citations in this format.

const TYPE_IN: Record<string, RefType> = {
  "journal article": "article-journal", "electronic article": "article-journal", book: "book", "edited book": "book", "electronic book": "book",
  "book section": "chapter", "electronic book section": "chapter", report: "report", "government document": "report", thesis: "thesis",
  "conference paper": "paper-conference", "conference proceedings": "paper-conference", "web page": "webpage", "newspaper article": "article",
  "magazine article": "article",
};

/** Parse EndNote tagged text. Records without a title are skipped with a warning. */
export function parseEnw(text: string): ParsedFile {
  const refs: Ref[] = [];
  const warnings: string[] = [];
  let localFiles = 0;
  let tags: [string, string][] = [];
  let n = 0;
  const flush = () => {
    if (!tags.length) return;
    n++;
    const r = fromTags(tags);
    // %> is the attached file, usually a path on the exporter's own computer.
    if (r && tags.some(([t, v]) => (t === ">" || t === "U") && isLocalFileLink(v))) localFiles++;
    if (r) refs.push(r); else warnings.push(`Skipped record ${n}: it has no title.`);
    tags = [];
  };
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^%(\S)\s?(.*)$/.exec(raw);
    if (m) {
      if (m[1] === "0") flush();
      tags.push([m[1], m[2].trim()]);
    } else if (!raw.trim()) {
      flush();
    } else if (tags.length) {
      const last = tags[tags.length - 1];
      last[1] = `${last[1]} ${raw.trim()}`.trim();
    }
  }
  flush();
  if (!refs.length && !warnings.length) warnings.push("No records were found. Is this an EndNote .enw file?");
  return { refs, warnings, localFiles };
}

function fromTags(tags: [string, string][]): Ref | null {
  const first = (k: string) => tags.find(([t, v]) => t === k && v)?.[1];
  const all = (k: string) => tags.filter(([t, v]) => t === k && v).map(([, v]) => v);
  const type = TYPE_IN[(first("0") ?? "").toLowerCase()] ?? "other";
  const title = first("T");
  if (!title) return null;
  const year = /(\d{4})/.exec(first("D") ?? "")?.[1];
  const container = first("B");
  const doiRaw = first("R") ?? all("U").find((u) => /doi\.org\//i.test(u));
  // %M is EndNote's accession number; from PubMed it is the PMID.
  const acc = first("M");
  const ref: Ref = {
    type,
    title,
    authors: all("A").map(parsePersonName),
    editors: all("E").map(parsePersonName),
    journal: type === "book" || type === "chapter" ? undefined : first("J") ?? (type === "article-journal" ? container : undefined),
    containerTitle: type === "chapter" || type === "paper-conference" ? container : undefined,
    year: year ? Number(year) : undefined,
    volume: first("V"), issue: first("N"), pages: first("P"),
    publisher: first("I"),
    doi: normalizeDoi(doiRaw),
    pmid: acc && /^\d{1,9}$/.test(acc) && /pubmed|medline/i.test(first("W") ?? first("~") ?? "pubmed") ? acc : undefined,
    url: all("U").find((u) => !/doi\.org\//i.test(u)),
    abstract: first("X"),
    keywords: all("K").flatMap((k) => k.split(/\s*[;\n]\s*/)).filter(Boolean),
    ...splitStandardNumber(all("@").join("; ")),
    edition: first("7"),
    language: first("G"),
    notes: first("Z"),
  };
  if (!ref.editors?.length) delete ref.editors;
  return sanitizeRef(ref);
}
