import type { LitSource, Work } from "@/lib/literature/types";
import { toCslItem } from "@/lib/refs/convert";
import { workToRef } from "@/lib/literature/convert";

// A real search, made with the app's own code on the day below: searchAll({ keywords }, ["pubmed", "europepmc", "openalex"]), the
// databases a combined search covers when none are ticked. The papers are four of those it found, as the databases describe them.

export const SEARCH = { keywords: "myopia prevalence school children", on: "30 December 2026" };
/** How many papers each database reported. */
export const TOTALS: Partial<Record<LitSource, number>> = { pubmed: 2080, europepmc: 10023, openalex: 1331 };

type Found = Pick<Work, "id" | "source" | "type" | "title" | "authors" | "journal" | "year" | "volume" | "issue" | "pages" | "doi" | "pmid"> & { foundIn: LitSource[] };
const people = (names: string) => names.split(", ").map((n) => { const [family, ...given] = n.split(" "); return { family, given: given.join(" ") }; });

export const FOUND: Found[] = [
  {
    id: "pubmed:35113922", source: "pubmed", type: "article-journal", title: "Systematic review and meta-analysis of myopia prevalence in African school children",
    authors: people("Ovenseri-Ogbomo G, Osuagwu U L, Ekpenyong B N, Agho K, Ekure E, Ndep A O, Ocansey S, Mashige K P, Naidoo K S, Ogbuehi K C"),
    journal: "PloS one", year: 2022, volume: "17", issue: "2", pages: "e0263335", doi: "10.1371/journal.pone.0263335", pmid: "35113922", foundIn: ["pubmed", "openalex"],
  },
  {
    id: "openalex:W2086226390", source: "openalex", type: "article-journal", title: "Prevalence of myopia among primary school children in eastern Sydney",
    authors: people("Junghans Barbara M, Crewther Sheila Gillard"),
    journal: "Clinical and Experimental Optometry", year: 2003, volume: "86", issue: "5", pages: "339-345", doi: "10.1111/j.1444-0938.2003.tb03130.x", pmid: "14558856", foundIn: ["openalex"],
  },
  {
    id: "pubmed:33075102", source: "pubmed", type: "article-journal", title: "Prevalence of myopia in Indian school children: Meta-analysis of last four decades",
    authors: people("Agarwal D, Saxena R, Gupta V, Mani K, Dhiman R, Bhardawaj A, Vashist P"),
    journal: "PloS one", year: 2020, volume: "15", issue: "10", pages: "e0240750", doi: "10.1371/journal.pone.0240750", pmid: "33075102", foundIn: ["pubmed", "openalex"],
  },
  {
    id: "pubmed:18294691", source: "pubmed", type: "article-journal", title: "Outdoor activity reduces the prevalence of myopia in children",
    authors: people("Rose K A, Morgan I G, Ip J, Kifley A, Huynh S, Smith W, Mitchell P"),
    journal: "Ophthalmology", year: 2008, volume: "115", issue: "8", pages: "1279-85", doi: "10.1016/j.ophtha.2007.12.019", pmid: "18294691", foundIn: ["pubmed"],
  },
];

/** The paper that is saved and then cited, as the app keeps it for its citation styles. */
export const SAVED = FOUND[1];
export const SAVED_ITEM = toCslItem(workToRef(SAVED), "33333333-0000-4000-8000-000000000100");
