import { describe, expect, it } from "vitest";
import { claimTerms, foundWork, haveFrom, webCandidates, webSources, workLabel } from "../support-web";
import { verifySupport } from "../ai";
import type { Work } from "../../literature/types";

const W = (o: Partial<Work>): Work => ({ id: "x", source: "europepmc", type: "article-journal", title: "A study", authors: [{ family: "Okello", given: "J" }, { family: "Nankya" }, { family: "Smith" }], year: 2021, journal: "BMC Ophthalmology", abstract: "x".repeat(200), ...o });

describe("searching published papers for a claim", () => {
  it("keeps the distinctive words of a claim, in order, without numbers or filler", () => {
    expect(claimTerms("Studies have shown that diabetic retinopathy affects about 35% of people with diabetes in sub-Saharan Africa.")).toEqual(["diabetic", "retinopathy", "affects", "people", "diabetes", "sub-saharan", "africa"]);
    expect(claimTerms("It is what it is.")).toEqual([]);
    expect(claimTerms("Myopia myopia MYOPIA in children", 7)).toEqual(["myopia", "children"]);
  });
  it("labels a found paper by first author, year and journal", () => {
    expect(workLabel(W({}))).toBe("Okello et al. 2021, BMC Ophthalmology");
    expect(workLabel({ authors: [], year: undefined, journal: undefined })).toBe("Anonymous");
  });
  it("checks only papers with an abstract that are not retracted or already saved", () => {
    const have = haveFrom([{ doi: "https://doi.org/10.1000/SAVED", pmid: "111", title: "Saved by title" }]);
    const works = [
      W({ id: "1", doi: "10.1000/saved" }), W({ id: "2", pmid: "111" }), W({ id: "3", title: "Saved by title!" }),
      W({ id: "4", doi: "10.1000/new", isRetracted: true }), W({ id: "5", doi: "10.1000/short", abstract: "Too short." }),
      W({ id: "6", doi: "10.1000/ok" }), W({ id: "7", doi: "10.1000/OK" }),
    ];
    const c = webCandidates(works, have);
    expect(c.usable.map((w) => w.id)).toEqual(["6"]);
    expect(c).toMatchObject({ alreadySaved: 3, retracted: 1, noAbstract: 1 });
  });
  it("keeps only the identifiers needed to save the paper again, and a safe link", () => {
    expect(foundWork(W({ doi: "10.1000/ok", pmid: "9", openalexId: "W1", landingUrl: "javascript:alert(1)" }))).toEqual({ title: "A study", source: "europepmc", doi: "10.1000/ok", pmid: "9", openalexId: "W1", year: 2021, url: "https://doi.org/10.1000/ok" });
    expect(foundWork(W({ landingUrl: "javascript:alert(1)" })).url).toBeUndefined();
    expect(foundWork(W({ doi: "not a doi", landingUrl: "https://example.org/p" })).url).toBe("https://example.org/p");
  });
  it("passes found papers to the support check, and a match keeps the paper so it can be saved", () => {
    const sources = webSources([W({ doi: "10.1000/ok", abstract: "In Kampala, myopia affected 12% of schoolchildren aged 10 to 15 years in 2019." + " Further text.".repeat(20) })]);
    expect(sources[0]).toMatchObject({ n: 1, kind: "web", refId: null, label: "Okello et al. 2021, BMC Ophthalmology: A study" });
    const m = verifySupport({ matches: [
      { source: 1, relation: "supports", quote: "myopia affected 12% of schoolchildren", note: "Same population." },
      { source: 1, relation: "supports", quote: "a quote that is not there", note: "" },
    ] }, sources, []);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ refId: null, work: { doi: "10.1000/ok" }, quote: "myopia affected 12% of schoolchildren" });
  });
});
