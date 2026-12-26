import { describe, expect, it } from "vitest";
import { planFileImport } from "../file-import";
import { CTGOV_MAX, cleanTrialQuery, fetchTrials, parseTrialPage, trialQueryText, trialSearchUrl, trialSearchWebUrl, trialToItem } from "../trial-register";

const study = (nct: string, title: string, extra: Record<string, unknown> = {}) => ({
  protocolSection: {
    identificationModule: { nctId: nct, briefTitle: title, officialTitle: `${title}: a randomised trial` },
    statusModule: { overallStatus: "COMPLETED", startDateStruct: { date: "2019-03" } },
    sponsorCollaboratorsModule: { leadSponsor: { name: "Makerere University" } },
    descriptionModule: { briefSummary: "Compares two eye drops." },
    conditionsModule: { conditions: ["Glaucoma"], keywords: ["intraocular pressure"] },
    designModule: { studyType: "INTERVENTIONAL", phases: ["PHASE3"], enrollmentInfo: { count: 120 } },
    armsInterventionsModule: { interventions: [{ name: "Latanoprost" }, { name: "Timolol" }] },
    ...extra,
  },
  hasResults: true,
});

const page = (studies: unknown[], next?: string, total?: number) => ({ studies, ...(next ? { nextPageToken: next } : {}), ...(total != null ? { totalCount: total } : {}) });
const fakeFetch = (pages: unknown[], seen: string[] = [], status = 200) => (async (url: string) => {
  seen.push(String(url));
  const body = pages[seen.length - 1];
  return new Response(JSON.stringify(body), { status });
}) as unknown as typeof fetch;

describe("ClinicalTrials.gov search", () => {
  it("builds the API and website searches from the fields given", () => {
    const q = cleanTrialQuery({ condition: " glaucoma ", intervention: "latanoprost", terms: "" })!;
    const api = new URL(trialSearchUrl(q, "tok"));
    expect(api.origin + api.pathname).toBe("https://clinicaltrials.gov/api/v2/studies");
    expect(api.searchParams.get("query.cond")).toBe("glaucoma");
    expect(api.searchParams.get("query.intr")).toBe("latanoprost");
    expect(api.searchParams.has("query.term")).toBe(false);
    expect(api.searchParams.get("countTotal")).toBe("true");
    expect(api.searchParams.get("pageToken")).toBe("tok");
    expect(trialSearchWebUrl(q)).toBe("https://clinicaltrials.gov/search?cond=glaucoma&intr=latanoprost");
    expect(trialQueryText(q)).toBe("Condition or disease: glaucoma; Intervention or treatment: latanoprost");
    expect(cleanTrialQuery({ condition: " ", intervention: "", terms: "" })).toBeNull();
  });

  it("turns a registered study into a record for Screening", () => {
    const it0 = trialToItem(study("NCT01234567", "Latanoprost versus timolol"))!;
    expect(it0.ref).toMatchObject({
      type: "report", title: "Latanoprost versus timolol", authors: [{ literal: "Makerere University" }], year: 2019,
      publisher: "ClinicalTrials.gov", url: "https://clinicaltrials.gov/study/NCT01234567", abstract: "Compares two eye drops.", keywords: ["intraocular pressure"],
    });
    expect(it0.ref.notes).toContain("Registration: NCT01234567 (ClinicalTrials.gov)");
    expect(it0.ref.notes).toContain("Interventional; Phase 3; Completed");
    expect(it0.ref.notes).toContain("Enrolment: 120");
    expect(it0.ref.notes).toContain("Interventions: Latanoprost, Timolol");
    expect(it0.ref.notes).toContain("Results posted on the register");
    expect(trialToItem(study("NCT1", "Bad id"))).toBeNull();
    expect(trialToItem(study("NCT01234568", " "))).toBeNull();
  });

  it("reads every page and keeps the register's count", async () => {
    const seen: string[] = [];
    const r = await fetchTrials({ condition: "glaucoma", intervention: "", terms: "" }, fakeFetch([
      page([study("NCT00000001", "A"), study("NCT00000002", "B")], "p2", 4),
      page([study("NCT00000003", "C"), study("BAD", "D")]),
    ], seen));
    expect(seen).toHaveLength(2);
    expect(new URL(seen[1]).searchParams.get("pageToken")).toBe("p2");
    expect(r).toMatchObject({ ok: true, total: 4, skipped: 1 });
    if (r.ok) expect(r.items.map((i) => i.ref.title)).toEqual(["A", "B", "C"]);
  });

  it("refuses a search too big to bring in whole, and says why a search failed", async () => {
    const big = await fetchTrials({ condition: "cancer", intervention: "", terms: "" }, fakeFetch([page([study("NCT00000001", "A")], "p2", CTGOV_MAX + 1)]));
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.error).toMatch(/Narrow it/);
    const bad = await fetchTrials({ condition: "x(", intervention: "", terms: "" }, fakeFetch([{}], [], 400));
    expect(!bad.ok && bad.error).toMatch(/could not read that search/);
    const down = await fetchTrials({ condition: "x", intervention: "", terms: "" }, (async () => { throw new Error("offline"); }) as unknown as typeof fetch);
    expect(!down.ok && down.error).toMatch(/did not answer in time/);
  });

  it("skips registered studies already in the review", () => {
    const items = parseTrialPage(page([study("NCT00000001", "Latanoprost versus timolol in glaucoma"), study("NCT00000002", "A new trial")])).items;
    const plan = planFileImport([["Latanoprost versus timolol in glaucoma", 2019, null, null, "Makerere University"]], items);
    expect(plan.duplicates).toBe(1);
    expect(plan.unique.map((u) => u.ref.title)).toEqual(["A new trial"]);
  });
});
