import { normalizeDoi } from "../refs/model";
import { shortCitation } from "../literature/convert";
import type { Work } from "../literature/types";
import type { FoundWork, SupportSource } from "./ai";

// Finding support for a claim outside the project: the words to search public databases with, which papers found there are worth
// checking (they have an abstract, are not retracted and are not already saved), and how they are labelled. Pure, so it is tested
// directly; the search and the AI check run in the writing actions.

const STOP = new Set(("a an the and or but nor of in on at to for from by with without within among between into onto over under about above below " +
  "is are was were be been being has have had do does did can could may might must shall should will would this that these those it its " +
  "their there they them than then thus also such which who whom whose what when where why how not no more most less least many much " +
  "some any all each other another both either neither only very however therefore although though while whereas because since " +
  "found shown showed show shows suggest suggests suggested reported report reports study studies studied research evidence data " +
  "result results finding findings paper article review literature recent recently previous previously known well often usually " +
  "increase increased decrease decreased high higher low lower large larger small smaller several various including include includes " +
  "one two three first second third per cent percent around approximately nearly almost about due associated association among").split(/\s+/));

/** Up to `max` distinctive words of a claim, in the order written, for a database search. Numbers and common words are left out. */
export function claimTerms(claim: string, max = 7): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of claim.toLowerCase().match(/[\p{L}][\p{L}\p{N}'-]*/gu) ?? []) {
    const w = raw.replace(/^'+|'+$/g, "").replace(/'s$/, "");
    if (w.length < 3 || STOP.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

/** "Smith et al. 2020, Lancet": how a found paper is named before it is saved. */
export function workLabel(w: Pick<Work, "authors" | "year" | "journal">): string {
  return `${shortCitation(w.authors ?? [], w.year)}${w.journal ? `, ${w.journal}` : ""}`;
}

const normTitle = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export type Have = { dois: Set<string>; pmids: Set<string>; titles: Set<string> };

export function haveFrom(refs: { doi?: string | null; pmid?: string | null; title?: string | null }[]): Have {
  const have: Have = { dois: new Set(), pmids: new Set(), titles: new Set() };
  for (const r of refs) {
    const d = normalizeDoi(r.doi ?? undefined);
    if (d) have.dois.add(d.toLowerCase());
    if (r.pmid) have.pmids.add(r.pmid);
    if (r.title) have.titles.add(normTitle(r.title));
  }
  return have;
}

/** Papers worth checking: an abstract of some length, not retracted, and not already saved in the project. */
export function webCandidates(works: Work[], have: Have): { usable: Work[]; alreadySaved: number; retracted: number; noAbstract: number } {
  let alreadySaved = 0, retracted = 0, noAbstract = 0;
  const usable: Work[] = [];
  const seen = new Set<string>();
  for (const w of works) {
    const doi = normalizeDoi(w.doi)?.toLowerCase();
    const key = doi ?? w.pmid ?? normTitle(w.title);
    if (seen.has(key)) continue;
    seen.add(key);
    if ((doi && have.dois.has(doi)) || (w.pmid && have.pmids.has(w.pmid)) || have.titles.has(normTitle(w.title))) { alreadySaved++; continue; }
    if (w.isRetracted) { retracted++; continue; }
    if (!w.abstract || w.abstract.trim().length < 150) { noAbstract++; continue; }
    usable.push(w);
  }
  return { usable, alreadySaved, retracted, noAbstract };
}

/** What is needed to fetch the paper again from its source and save it. Nothing the browser sends back is trusted beyond these ids. */
export function foundWork(w: Work): FoundWork {
  const out: FoundWork = { title: w.title.slice(0, 300), source: w.source };
  if (w.doi) out.doi = w.doi;
  if (w.pmid) out.pmid = w.pmid;
  if (w.openalexId) out.openalexId = w.openalexId;
  if (w.epmcId) out.epmcId = w.epmcId;
  if (w.s2Id) out.s2Id = w.s2Id;
  if (w.year) out.year = w.year;
  const doi = normalizeDoi(w.doi);
  const url = doi ? `https://doi.org/${doi}` : w.landingUrl;
  if (url && /^https:\/\//.test(url)) out.url = url;
  return out;
}

export function webSources(works: Work[]): SupportSource[] {
  return works.map((w, i) => ({ n: i + 1, kind: "web", refId: null, title: w.title, label: `${workLabel(w)}: ${w.title}`.slice(0, 400), text: (w.abstract ?? "").slice(0, 2500), work: foundWork(w) }));
}
