import type { FileItem } from "@/lib/refs/parse-file";
import type { Ref } from "@/lib/refs/model";

// ClinicalTrials.gov, the trial register the Cochrane Handbook (4.3.3) asks reviewers to search, through its public API (version 2,
// https://clinicaltrials.gov/data-api/api). Each registered study becomes a record for Screening: its title, the brief summary as the
// abstract, the start year and the register's own page. Pure helpers, for tests; the request is made on the server.

export const CTGOV_API = "https://clinicaltrials.gov/api/v2/studies";
/** The API's largest page. */
export const CTGOV_PAGE = 1000;
/** Records one search may bring into Screening, as for a database export. */
export const CTGOV_MAX = 5000;

export type TrialQuery = { condition: string; intervention: string; terms: string };

const clean = (s: unknown, max = 500) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function cleanTrialQuery(q: Partial<TrialQuery> | null | undefined): TrialQuery | null {
  const out = { condition: clean(q?.condition), intervention: clean(q?.intervention), terms: clean(q?.terms) };
  return out.condition || out.intervention || out.terms ? out : null;
}

/** The search as it would be written in a methods section and the search log. */
export function trialQueryText(q: TrialQuery): string {
  return [q.condition && `Condition or disease: ${q.condition}`, q.intervention && `Intervention or treatment: ${q.intervention}`, q.terms && `Other terms: ${q.terms}`].filter(Boolean).join("; ");
}

/** One page of the search from the API, with the total count. */
export function trialSearchUrl(q: TrialQuery, pageToken?: string): string {
  const p = new URLSearchParams({ format: "json", pageSize: String(CTGOV_PAGE), countTotal: "true" });
  if (q.condition) p.set("query.cond", q.condition);
  if (q.intervention) p.set("query.intr", q.intervention);
  if (q.terms) p.set("query.term", q.terms);
  if (pageToken) p.set("pageToken", pageToken);
  return `${CTGOV_API}?${p.toString()}`;
}

/** The same search on the ClinicalTrials.gov website, for the researcher to check. */
export function trialSearchWebUrl(q: TrialQuery): string {
  const p = new URLSearchParams();
  if (q.condition) p.set("cond", q.condition);
  if (q.intervention) p.set("intr", q.intervention);
  if (q.terms) p.set("term", q.terms);
  return `https://clinicaltrials.gov/search?${p.toString()}`;
}

type Study = {
  protocolSection?: {
    identificationModule?: { nctId?: string; briefTitle?: string; officialTitle?: string; organization?: { fullName?: string } };
    statusModule?: { overallStatus?: string; startDateStruct?: { date?: string }; completionDateStruct?: { date?: string } };
    sponsorCollaboratorsModule?: { leadSponsor?: { name?: string } };
    descriptionModule?: { briefSummary?: string };
    conditionsModule?: { conditions?: string[]; keywords?: string[] };
    designModule?: { studyType?: string; phases?: string[]; enrollmentInfo?: { count?: number } };
    armsInterventionsModule?: { interventions?: { name?: string }[] };
  };
  hasResults?: boolean;
};

const WORDS: Record<string, string> = { NOT_YET_RECRUITING: "Not yet recruiting", RECRUITING: "Recruiting", ENROLLING_BY_INVITATION: "Enrolling by invitation", ACTIVE_NOT_RECRUITING: "Active, not recruiting", COMPLETED: "Completed", SUSPENDED: "Suspended", TERMINATED: "Terminated", WITHDRAWN: "Withdrawn", UNKNOWN: "Unknown status", INTERVENTIONAL: "Interventional", OBSERVATIONAL: "Observational", EXPANDED_ACCESS: "Expanded access", NA: "Not applicable", EARLY_PHASE1: "Early phase 1", PHASE1: "Phase 1", PHASE2: "Phase 2", PHASE3: "Phase 3", PHASE4: "Phase 4" };
const word = (s: string | undefined) => (s ? WORDS[s] ?? s.toLowerCase().replace(/_/g, " ") : "");

/** One registered study as a record for Screening. Null when it has no id or title. */
export function trialToItem(s: Study): FileItem | null {
  const p = s.protocolSection ?? {};
  const id = p.identificationModule ?? {};
  const nct = clean(id.nctId, 20);
  const title = clean(id.briefTitle || id.officialTitle, 1000);
  if (!/^NCT\d{8}$/.test(nct) || !title) return null;
  const sponsor = clean(p.sponsorCollaboratorsModule?.leadSponsor?.name || id.organization?.fullName, 300);
  const year = Number(/^(\d{4})/.exec(p.statusModule?.startDateStruct?.date ?? "")?.[1]);
  const notes = [
    `Registration: ${nct} (ClinicalTrials.gov)`,
    [word(p.designModule?.studyType), (p.designModule?.phases ?? []).map(word).filter((x) => x !== "Not applicable").join(", "), word(p.statusModule?.overallStatus)].filter(Boolean).join("; "),
    p.designModule?.enrollmentInfo?.count != null ? `Enrolment: ${p.designModule.enrollmentInfo.count}` : "",
    (p.conditionsModule?.conditions ?? []).length ? `Conditions: ${(p.conditionsModule!.conditions!).slice(0, 10).join(", ")}` : "",
    (p.armsInterventionsModule?.interventions ?? []).length ? `Interventions: ${p.armsInterventionsModule!.interventions!.map((x) => x.name).filter(Boolean).slice(0, 10).join(", ")}` : "",
    s.hasResults ? "Results posted on the register" : "",
    id.officialTitle && id.officialTitle !== id.briefTitle ? `Official title: ${clean(id.officialTitle, 1000)}` : "",
  ].filter(Boolean).join("\n");
  const ref: Ref = {
    type: "report", title, authors: sponsor ? [{ literal: sponsor }] : [], publisher: "ClinicalTrials.gov", url: `https://clinicaltrials.gov/study/${nct}`,
    ...(Number.isInteger(year) && year > 1900 && year < 2200 ? { year } : {}),
    ...(p.descriptionModule?.briefSummary ? { abstract: clean(p.descriptionModule.briefSummary, 20000) } : {}),
    ...((p.conditionsModule?.keywords ?? []).length ? { keywords: p.conditionsModule!.keywords!.slice(0, 20).map((k) => clean(k, 100)) } : {}),
    notes,
  };
  return { ref, tags: [] };
}

/** One API page: its records, the next page's token and the total the API counted. */
export function parseTrialPage(json: unknown): { items: FileItem[]; next: string | null; total: number | null } {
  const o = (json ?? {}) as { studies?: Study[]; nextPageToken?: string; totalCount?: number };
  return {
    items: (Array.isArray(o.studies) ? o.studies : []).map(trialToItem).filter((x): x is FileItem => !!x),
    next: typeof o.nextPageToken === "string" && o.nextPageToken ? o.nextPageToken : null,
    total: typeof o.totalCount === "number" && Number.isInteger(o.totalCount) ? o.totalCount : null,
  };
}

export type TrialSearch = { ok: true; items: FileItem[]; total: number; skipped: number } | { ok: false; error: string };

/**
 * Runs the search and reads every page. The count is the register's own; a record with no id or title is counted as skipped, so
 * records identified (items + skipped) still equals the register's count. A search over CTGOV_MAX is refused, not cut short, so
 * the PRISMA numbers always cover the whole search.
 */
export async function fetchTrials(q: TrialQuery, f: typeof fetch = fetch, timeoutMs = 20000): Promise<TrialSearch> {
  const items: FileItem[] = [];
  let total: number | null = null;
  let seen = 0;
  let token: string | undefined;
  for (let page = 0; page < Math.ceil(CTGOV_MAX / CTGOV_PAGE) + 1; page++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let json: unknown;
    try {
      const res = await f(trialSearchUrl(q, token), { headers: { Accept: "application/json", "User-Agent": "ToProt/1.0 (https://www.toprot.org; systematic review screening)" }, signal: ctl.signal, cache: "no-store" });
      if (res.status === 400) return { ok: false, error: "ClinicalTrials.gov could not read that search. Check the words and any brackets or quotes." };
      if (!res.ok) return { ok: false, error: `ClinicalTrials.gov did not answer (error ${res.status}). Try again in a minute.` };
      json = await res.json();
    } catch {
      return { ok: false, error: "ClinicalTrials.gov did not answer in time. Try again in a minute." };
    } finally {
      clearTimeout(timer);
    }
    const p = parseTrialPage(json);
    if (total === null) total = p.total;
    if (total !== null && total > CTGOV_MAX) return { ok: false, error: `This search finds ${total.toLocaleString("en-GB")} studies, more than the ${CTGOV_MAX.toLocaleString("en-GB")} that can be brought in at once. Narrow it, for example with a condition and an intervention.` };
    seen += Array.isArray((json as { studies?: unknown[] })?.studies) ? (json as { studies: unknown[] }).studies.length : 0;
    items.push(...p.items);
    if (!p.next) break;
    token = p.next;
  }
  return { ok: true, items, total: total ?? seen, skipped: seen - items.length };
}
