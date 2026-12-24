import { describe, expect, it } from "vitest";
import { cohenKappa, consensus, finalAfterVotes, kappaWords, methodsSentence, pairAgreements, type Vote } from "../dual";

const v = (reviewerId: string, decision: string, updatedAt = "2026-12-23T10:00:00Z", reason = ""): Vote => ({ reviewerId, decision, reason, updatedAt });

describe("consensus", () => {
  it("waits for a second vote", () => {
    expect(consensus([])).toEqual({ state: "waiting", votes: 0 });
    expect(consensus([v("a", "include")])).toEqual({ state: "waiting", votes: 1 });
  });
  it("agrees when both votes are the same", () => {
    expect(consensus([v("a", "include"), v("b", "include")])).toEqual({ state: "agreed", decision: "include", reason: "" });
    expect(consensus([v("a", "exclude"), v("b", "exclude")])).toEqual({ state: "agreed", decision: "exclude", reason: "" });
  });
  it("keeps the earliest reason when two full-text exclusions agree", () => {
    const c = consensus([v("a", "exclude", "2026-12-23T11:00:00Z", "Wrong outcome"), v("b", "exclude", "2026-12-23T09:00:00Z", "Wrong population")]);
    expect(c).toEqual({ state: "agreed", decision: "exclude", reason: "Wrong population" });
  });
  it("is a disagreement when the votes differ or one is maybe", () => {
    expect(consensus([v("a", "include"), v("b", "exclude")])).toEqual({ state: "conflict" });
    expect(consensus([v("a", "maybe"), v("b", "maybe")])).toEqual({ state: "conflict" });
    expect(consensus([v("a", "include"), v("b", "maybe")])).toEqual({ state: "conflict" });
  });
});

describe("final decision after votes", () => {
  it("follows agreement, and clears when it is lost", () => {
    const none = { decision: null, reason: "", resolved: false };
    expect(finalAfterVotes([v("a", "include"), v("b", "include")], none)).toEqual({ decision: "include", reason: "" });
    expect(finalAfterVotes([v("a", "include"), v("b", "exclude")], { decision: "include", reason: "", resolved: false })).toEqual({ decision: null, reason: "" });
    expect(finalAfterVotes([v("a", "include")], none)).toEqual({ decision: null, reason: "" });
  });
  it("never changes a resolved decision", () => {
    expect(finalAfterVotes([v("a", "include"), v("b", "include")], { decision: "exclude", reason: "", resolved: true })).toEqual({ decision: "exclude", reason: "" });
  });
});

describe("Cohen's kappa", () => {
  it("matches the textbook 2x2 example (po 0.70, pe 0.50, kappa 0.40)", () => {
    const pairs: [string, string][] = [
      ...Array(20).fill(["yes", "yes"]), ...Array(5).fill(["yes", "no"]), ...Array(10).fill(["no", "yes"]), ...Array(15).fill(["no", "no"]),
    ];
    expect(cohenKappa(pairs)).toBeCloseTo(0.4, 10);
  });
  it("is 1 for perfect agreement over two categories and negative below chance", () => {
    expect(cohenKappa([["a", "a"], ["b", "b"], ["a", "a"]])).toBe(1);
    expect(cohenKappa([["a", "b"], ["b", "a"]])).toBe(-1);
  });
  it("is not defined with one item or one category only", () => {
    expect(cohenKappa([["a", "a"]])).toBeNull();
    expect(cohenKappa([["a", "a"], ["a", "a"]])).toBeNull();
  });
  it("words follow Landis and Koch", () => {
    expect([kappaWords(null), kappaWords(-0.1), kappaWords(0.1), kappaWords(0.3), kappaWords(0.5), kappaWords(0.7), kappaWords(0.9)])
      .toEqual(["not defined", "poor", "slight", "fair", "moderate", "substantial", "almost perfect"]);
  });
});

describe("pair agreements", () => {
  it("pairs reviewers on the records both decided", () => {
    const votes = [
      { referenceId: "r1", reviewerId: "b", decision: "include" }, { referenceId: "r1", reviewerId: "a", decision: "include" },
      { referenceId: "r2", reviewerId: "a", decision: "exclude" }, { referenceId: "r2", reviewerId: "b", decision: "include" },
      { referenceId: "r3", reviewerId: "a", decision: "exclude" }, { referenceId: "r3", reviewerId: "b", decision: "exclude" },
      { referenceId: "r4", reviewerId: "a", decision: "exclude" },
      { referenceId: "r4", reviewerId: "c", decision: "exclude" },
    ];
    const p = pairAgreements(votes);
    expect(p[0]).toMatchObject({ a: "a", b: "b", n: 3, same: 2 });
    expect(p[0].agreement).toBeCloseTo(2 / 3);
    // po 2/3; a: include 1/3, exclude 2/3; b: include 2/3, exclude 1/3; pe = 2/9 + 2/9 = 4/9; kappa = (6/9 - 4/9) / (5/9) = 0.4
    expect(p[0].kappa).toBeCloseTo(0.4, 10);
    expect(p[1]).toMatchObject({ a: "a", b: "c", n: 1, same: 1, kappa: null });
    expect(p.find((x) => x.a === "b" && x.b === "c")).toBeUndefined();
  });
});

describe("methods sentence", () => {
  it("uses only the numbers found", () => {
    const ta = { a: "a", b: "b", n: 200, same: 180, agreement: 0.9, kappa: 0.7123 };
    expect(methodsSentence(ta, null)).toBe("Two reviewers independently screened titles and abstracts (agreement 90% on 200 records, Cohen's kappa 0.71). Disagreements were resolved by discussion or by a third reviewer.");
    expect(methodsSentence(null, null)).toMatch(/^Two reviewers independently screened titles and abstracts, then full texts\./);
  });
});
