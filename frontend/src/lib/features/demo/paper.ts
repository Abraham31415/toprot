import { logEntries } from "@/lib/literature/explorer-state";
import { mergeWork } from "@/lib/literature/search";
import type { LitSource, Work } from "@/lib/literature/types";
import { prismaCounts } from "@/lib/review/prisma";
import { FOUND, SEARCH, TOTALS } from "./search";

// What the Literature page follows: one paper that the search in ./search.ts found in two databases, as each of them describes it (asked
// on the same day), and what the app makes of it. That page is drawn on every visit, so nothing here may read a file: the citations are
// kept as text, and lib/features/__tests__/literature.test.ts compares them with what the citation engine writes.

const { foundIn, ...paper } = FOUND[0];

export const IN_PUBMED: Work = {
  ...paper, sourceType: "Journal Article", publicationTypes: ["Journal Article", "Meta-Analysis", "Systematic Review"],
  landingUrl: "https://pubmed.ncbi.nlm.nih.gov/35113922/", openAccess: { isOa: true, status: "pmc", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8812871/" },
};
export const IN_OPENALEX: Work = {
  ...paper, id: "openalex:W4210791979", source: "openalex", sourceType: "review", journal: "PLoS ONE", openalexId: "W4210791979", citedBy: 85, referencesCount: 74,
  landingUrl: "https://doi.org/10.1371/journal.pone.0263335", openAccess: { isOa: true, status: "gold", url: "https://journals.plos.org/plosone/article/file?id=10.1371/journal.pone.0263335&type=printable" },
};
/** The one result the search shows for both. */
export const PAPER: Work = { ...mergeWork(IN_PUBMED, IN_OPENALEX), foundIn };

/** What the paper found, as a sentence in a background section. Its abstract gives a pooled prevalence of 4.7% in African children. */
export const SENTENCE = "In Africa, about one school child in twenty has myopia";

/** The paper as three citation styles write it: in the text, and in the reference list. */
export const CITED = [
  { id: "apa", name: "APA", label: "(Ovenseri-Ogbomo et al., 2022)", reference: '<div class="csl-entry">Ovenseri-Ogbomo, G., Osuagwu, U. L., Ekpenyong, B. N., Agho, K., Ekure, E., Ndep, A. O., Ocansey, S., Mashige, K. P., Naidoo, K. S., &#38; Ogbuehi, K. C. (2022). Systematic review and meta-analysis of myopia prevalence in African school children. <i>PloS One</i>, <i>17</i>(2), e0263335. https://doi.org/10.1371/journal.pone.0263335</div>' },
  { id: "elsevier-vancouver", name: "Vancouver", label: "[1]", reference: '<div class="csl-entry"><div class="csl-left-margin">[1]</div><div class="csl-right-inline">Ovenseri-Ogbomo G, Osuagwu UL, Ekpenyong BN, Agho K, Ekure E, Ndep AO, et al. Systematic review and meta-analysis of myopia prevalence in African school children. PloS One 2022;17:e0263335. https://doi.org/10.1371/journal.pone.0263335.</div></div>' },
  { id: "harvard-cite-them-right", name: "Harvard", label: "(Ovenseri-Ogbomo <i>et al.</i>, 2022)", reference: '<div class="csl-entry">Ovenseri-Ogbomo, G. <i>et al.</i> (2022) “Systematic review and meta-analysis of myopia prevalence in African school children,” <i>PloS one</i>, 17(2), p. e0263335. Available at: https://doi.org/10.1371/journal.pone.0263335.</div>' },
] as const;

/** The search as the app words it for each database. */
export const SENT: Partial<Record<LitSource, string>> = {
  pubmed: `(${SEARCH.keywords})`, europepmc: `TITLE_ABS:(${SEARCH.keywords})`, openalex: `filter=title_and_abstract.search:${SEARCH.keywords}`,
};
/** What "Log this search" writes to the project's search log. */
export const LOG = logEntries(
  { source: "all", total: 0, perSource: (Object.keys(SENT) as LitSource[]).map((source) => ({ source, total: TOTALS[source]!, notes: [], sentQuery: SENT[source] })) }, SEARCH.keywords, false,
);
/** The first number of the PRISMA diagram, counted from that log. */
export const IDENTIFIED = prismaCounts(
  LOG.map((s) => ({ source: s.name, kind: s.kind, recordsIdentified: s.identified, resultsCount: s.total })), [], { duplicates: 0, automation: 0, other: 0 }, 0,
).databasesTotal;
