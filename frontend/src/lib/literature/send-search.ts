import { EPMC_MAX_PAGE } from "./europepmc";
import { S2_MAX_RESULTS } from "./semanticscholar";
import { sameWork } from "./explorer-state";
import { SOURCE_INFO, isRanked, type LitSource, type SearchResult, type Work } from "./types";

// Sending a whole search to Screening: every record of the search, page by page, into a new collection of the project, with
// the search logged so the PRISMA numbers line up. The browser pages through the public search route and the server saves the
// records in batches (each record fetched again from its source, as for ticked rows), so no single request runs for minutes.

/** The most records one send adds. */
export const SEND_MAX = 5_000;
/**
 * Semantic Scholar and Crossref rank every paper that matches any of the words, so their searches have no natural end. A send
 * takes their first RANKED_TOP by relevance, says so in the log, and records that number as the records identified.
 */
export const RANKED_TOP = 100;
/** Records asked for per page: the most the search route returns. */
export const SEND_PAGE_SIZE = 25;
/** Tries per page before the send gives up. */
export const PAGE_TRIES = 3;

/** How far each database can be paged through here, in records. */
export function sourceReach(source: LitSource): number {
  if (source === "europepmc") return EPMC_MAX_PAGE * SEND_PAGE_SIZE;
  if (source === "semanticscholar") return S2_MAX_RESULTS;
  return 400 * SEND_PAGE_SIZE;
}

export type SourcePlan = { source: LitSource; total: number; ranked: boolean; want: number };

/**
 * What a send takes from each database, from the totals on each database's first page. A database that counts its matches
 * is taken whole or not at all, because a review screens every record a search found; a send that would pass SEND_MAX, or
 * a database whose matches cannot all be paged through, is refused with a message saying how to narrow the search.
 */
export function planSend(firsts: { source: LitSource; total: number; ranked?: boolean }[]): { plan: SourcePlan[]; records: number } | { error: string } {
  const plan: SourcePlan[] = [];
  for (const f of firsts) {
    const ranked = isRanked(f);
    const reach = sourceReach(f.source);
    if (!ranked && f.total > reach) {
      return { error: `${SOURCE_INFO[f.source].name} finds ${f.total.toLocaleString("en-GB")} records, but only its first ${reach.toLocaleString("en-GB")} can be paged through here. Narrow the search, for example by years, and send each part.` };
    }
    plan.push({ source: f.source, total: f.total, ranked, want: ranked ? Math.min(RANKED_TOP, f.total, reach) : f.total });
  }
  const records = plan.reduce((n, p) => n + p.want, 0);
  if (records > SEND_MAX) return { error: `This search finds ${records.toLocaleString("en-GB")} records; at most ${SEND_MAX.toLocaleString("en-GB")} can be sent at once. Narrow the search, for example by years, and send each part.` };
  if (!records) return { error: "This search found no records to send." };
  return { plan, records };
}

/** A failed page request: the HTTP status (0 when the network failed) and how long the server asked us to wait. */
export class PageError extends Error {
  constructor(message: string, public status: number, public retryAfter?: number) { super(message); }
}

export type Collected = { plan: SourcePlan[]; firsts: SearchResult[]; fetched: { source: LitSource; works: Work[] }[] };

/**
 * Pages through every database of the search. The first page of each comes first, to plan the send; then the rest of the
 * pages, one at a time. A page that fails is asked again (after the wait the server named, up to 10 s) and the send stops
 * if it still fails, before anything is written, so the log never records a search that was only partly fetched.
 */
export async function collectSearch(
  sources: LitSource[],
  fetchPage: (source: LitSource, page: number) => Promise<SearchResult>,
  opts: { onProgress?: (got: number, of: number | null) => void; wait?: (ms: number) => Promise<void> } = {},
): Promise<Collected | { error: string }> {
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const ask = async (source: LitSource, page: number): Promise<SearchResult> => {
    for (let attempt = 1; ; attempt++) {
      try { return await fetchPage(source, page); } catch (e) {
        const err = e instanceof PageError ? e : new PageError("Could not reach the search service.", 0);
        if (attempt >= PAGE_TRIES || err.status === 400) throw err;
        await wait(Math.min(10, err.retryAfter ?? attempt * 2) * 1000);
      }
    }
  };
  const failed = (source: LitSource, page: number, e: unknown) =>
    ({ error: `${SOURCE_INFO[source].name} did not return page ${page} of the search${e instanceof Error && e.message ? ` (${e.message})` : ""}. Nothing was saved or logged. Try again in a minute.` });

  const firsts: SearchResult[] = [];
  for (const s of sources) {
    try { firsts.push(await ask(s, 1)); } catch (e) { return failed(s, 1, e); }
  }
  const planned = planSend(firsts.map((r, i) => ({ source: sources[i], total: r.total, ranked: r.ranked })));
  if ("error" in planned) return planned;
  const fetched = planned.plan.map((p, i) => ({ source: p.source, works: firsts[i].works.slice(0, p.want) }));
  let got = fetched.reduce((n, f) => n + f.works.length, 0);
  opts.onProgress?.(got, planned.records);
  for (const [i, p] of planned.plan.entries()) {
    const pages = Math.ceil(p.want / SEND_PAGE_SIZE);
    for (let page = 2; page <= pages && fetched[i].works.length < p.want; page++) {
      let r: SearchResult;
      try { r = await ask(p.source, page); } catch (e) { return failed(p.source, page, e); }
      // A list ranked by meaning and a counted search must not be mixed in one send.
      if (r.works.length && !!r.ranked !== !!firsts[i].ranked) return failed(p.source, page, null);
      // A database that runs out early (its count was an estimate) ends there.
      if (!r.works.length) break;
      const take = r.works.slice(0, p.want - fetched[i].works.length);
      fetched[i].works.push(...take);
      got += take.length;
      opts.onProgress?.(got, planned.records);
    }
  }
  return { plan: planned.plan, firsts, fetched };
}

/**
 * The records to add, each paper once. A paper found by several databases (or twice by one, when its ranking shifted
 * between pages) is kept from the first database in the search's order and counted as a duplicate, so that records
 * identified (per database) minus duplicates removed equals the records sent.
 */
export function dedupeForSend(fetched: { source: LitSource; works: Work[] }[]): { unique: Work[]; identified: Partial<Record<LitSource, number>>; duplicates: number } {
  const unique: Work[] = [];
  const identified: Partial<Record<LitSource, number>> = {};
  let duplicates = 0;
  for (const f of fetched) {
    identified[f.source] = (identified[f.source] ?? 0) + f.works.length;
    for (const w of f.works) {
      const i = unique.findIndex((u) => sameWork(u, w));
      if (i === -1) { unique.push({ ...w, foundIn: [w.source] }); continue; }
      duplicates++;
      const found = unique[i].foundIn ?? [unique[i].source];
      if (!found.includes(w.source)) unique[i] = { ...unique[i], foundIn: [...found, w.source] };
    }
  }
  return { unique, identified, duplicates };
}

/** A collection name from the search: the database, the words searched and the date, within the 80 characters allowed. */
export function sendCollectionName(sourceName: string, typed: string, date: string): string {
  const words = typed.replace(/\s+/g, " ").trim() || "search";
  const tail = ` (${date})`;
  const room = 80 - sourceName.length - 2 - tail.length;
  const cut = words.length > room ? `${words.slice(0, Math.max(1, room - 1)).trimEnd()}…` : words;
  return `${sourceName}: ${cut}${tail}`.slice(0, 80);
}

export type SendTally = { identified: number; crossDuplicates: number; saved: number; inProject: number; failed: number; notReached: number; firstFailure?: string };

/**
 * What a send did, in PRISMA's terms: records identified, duplicates removed (found by more than one database, or already in
 * the project and so not added again) and records added, then anything that did not get in.
 */
export function sendSummary(t: SendTally, collection: string): string {
  const removed = t.crossDuplicates + t.inProject;
  const why = [t.crossDuplicates ? `${t.crossDuplicates} found more than once` : "", t.inProject ? `${t.inProject} already in the project` : ""].filter(Boolean).join(", ");
  const parts = [
    `${t.identified.toLocaleString("en-GB")} record${t.identified === 1 ? "" : "s"} identified`,
    `${removed.toLocaleString("en-GB")} duplicate${removed === 1 ? "" : "s"} removed${why ? ` (${why})` : ""}`,
    `${t.saved.toLocaleString("en-GB")} added to "${collection}"`,
  ];
  const left = [t.failed ? `${t.failed} could not be saved${t.firstFailure ? ` (${t.firstFailure})` : ""}` : "", t.notReached ? `${t.notReached} not reached` : ""].filter(Boolean);
  return `${parts.join(", ")}.${left.length ? ` ${left.join(", ")}.` : ""}`;
}

/** What saveWorksToStudy reports for one batch, as far as a send needs it. */
type BatchResult = { error?: string; saved: number; skipped: unknown[]; failed: { reason: string }[]; referenceIds?: (string | null)[] };
export type SaveOutcome = { saved: number; inProject: number; failed: number; notReached: number; firstFailure?: string; error?: string; /** Records not in the project after this run (failed or not reached), to try again. */ remaining: Work[] };

/**
 * Saves records in batches the server accepts. A batch the server stopped early (a rate limit) or refused ends the run; what
 * it did not reach, and everything after it, is reported as not reached and kept to try again, with the records that failed.
 */
export async function saveInBatches(items: Work[], save: (batch: Work[]) => Promise<BatchResult>, batchSize: number, onProgress?: (done: number) => void): Promise<SaveOutcome> {
  const out: SaveOutcome = { saved: 0, inProject: 0, failed: 0, notReached: 0, remaining: [] };
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    let r: BatchResult;
    try { r = await save(batch); } catch { r = { error: "Could not reach the server.", saved: 0, skipped: [], failed: [] }; }
    if (r.error) { out.error = r.error; out.notReached += items.length - i; out.remaining.push(...items.slice(i)); break; }
    out.saved += r.saved; out.inProject += r.skipped.length; out.failed += r.failed.length;
    if (r.failed.length && !out.firstFailure) out.firstFailure = r.failed[0].reason;
    const reached = r.saved + r.skipped.length + r.failed.length;
    out.remaining.push(...batch.filter((_, j) => !r.referenceIds?.[j]));
    onProgress?.(Math.min(items.length, i + batch.length));
    if (reached < batch.length) {
      out.notReached += batch.length - reached + items.length - i - batch.length;
      out.remaining.push(...items.slice(i + batch.length));
      break;
    }
  }
  return out;
}
