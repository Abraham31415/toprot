import { describe, expect, it } from "vitest";
import { rankWorks, rankWorksForProject, topicOverlap } from "../rank-results";
import { apiQuery, EMPTY, searchFromUrl, searchToUrl } from "../explorer-state";
import type { Work } from "../types";

const W = (id: string, title: string, abstract: string): Work => ({ id, source: "pubmed", type: "article-journal", title, abstract, authors: [] });
const works = [
  W("t1", "Prevalence of ROPS tractors", "Farm operators and tractors with roll bars."),
  W("p1", "Cognition in ROP", "Young adults with recent-onset psychosis and depression."),
  W("t2", "ROPS on farms", "Tractors, acreage and operators."),
  W("e1", "ROP in Nairobi", "Preterm infants screened for retinopathy of prematurity."),
  W("e2", "Screening for ROP", "Retinopathy of prematurity in preterm infants with low birth weight."),
];
const topic = { title: "Prevalence of ROP in Kawempe National Referral Hospital", words: "To determine the prevalence of retinopathy of prematurity among preterm infants" };
const ids = (l: Work[]) => l.map((w) => w.id);

describe("rankWorksForProject", () => {
  it("moves the project's papers up and keeps every paper", async () => {
    const out = ids(await rankWorksForProject("ROP", works, topic, null));
    for (const other of ["p1", "t2"]) expect(out.indexOf("e1")).toBeLessThan(out.indexOf(other));
    expect(out.indexOf("e2")).toBeLessThan(out.indexOf("t2"));
    expect([...out].sort()).toEqual(ids(works).sort());
  });
  it("leaves a search on another subject in its own order", async () => {
    const other = ["Malaria nets", "Malaria vaccine", "Malaria in Gulu"].map((t, i) => W(`m${i}`, t, "Malaria transmission and mosquitoes."));
    expect(ids(await rankWorksForProject("malaria", other, topic, null))).toEqual(ids(await rankWorks("malaria", other)));
  });
  it("sends the title alone to be matched by meaning, and still works when that fails", async () => {
    const sent: string[] = [];
    const embed = (async (texts: string[], type: string) => { if (type === "query") sent.push(...texts); return texts.map(() => [1, 0]); }) as never;
    await rankWorksForProject("ROP", works, topic, embed);
    expect(sent).toEqual([topic.title]);
    const broken = (async () => { throw new Error("busy"); }) as never;
    expect(ids(await rankWorksForProject("ROP", works, topic, broken))).toEqual(ids(await rankWorksForProject("ROP", works, topic, null)));
  });
  it("does not take ROPS for ROP", () => { expect(topicOverlap("ROP", ["ROPS on farms", "ROP in infants"])[0]).toBe(0); });
});

describe("the choice to order by the search only", () => {
  it("is kept in the address and never sent to a database", () => {
    const snap = { source: "all" as const, form: { ...EMPTY, keywords: "ROP", ownOrder: true }, chase: null };
    expect(searchFromUrl(searchToUrl(snap, 1, "")).snap.form.ownOrder).toBe(true);
    expect(searchFromUrl("keywords=ROP").snap.form.ownOrder).toBe(false);
    expect(apiQuery(snap, 1, 20, ["pubmed"]).toString()).not.toContain("ownOrder");
  });
});
