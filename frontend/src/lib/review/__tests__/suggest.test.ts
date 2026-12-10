import { describe, expect, it } from "vitest";
import { ACCEPT_AS, buildSuggestUser, criteriaFrom, criteriaKey, SuggestSchema, verifySuggestions, type ScreenRecord } from "../suggest";

const criteria = criteriaFrom(["Preterm infants (born before 37 weeks)", "Reports ROP incidence or prevalence", "  "], ["Case reports", "Animal studies"]);
const records: ScreenRecord[] = [
  { n: 1, referenceId: "r1", title: "Incidence of retinopathy of prematurity in Nigeria", abstract: "We screened 410 preterm infants born before 34 weeks; the incidence of ROP was 21%." },
  { n: 2, referenceId: "r2", title: "Oxygen toxicity in a mouse model of retinopathy", abstract: "Neonatal mice were exposed to 75% oxygen for five days." },
  { n: 3, referenceId: "r3", title: "ROP screening services", abstract: "" },
];
const rec = (o: Partial<{ record: number; suggestion: "include" | "exclude" | "unsure"; criteria: string[]; reason: string; quote: string }>) =>
  ({ record: 1, suggestion: "include" as const, criteria: ["I1", "I2"], reason: "Preterm infants with ROP incidence (I1, I2).", quote: "the incidence of ROP was 21%", ...o });

describe("criteriaFrom and criteriaKey", () => {
  it("numbers the protocol's criteria and skips blanks", () => {
    expect(criteria.map((c) => `${c.id}:${c.kind}`)).toEqual(["I1:inclusion", "I2:inclusion", "E1:exclusion", "E2:exclusion"]);
    expect(criteriaFrom(null, "not a list")).toEqual([]);
  });
  it("changes when the criteria change, and not otherwise", () => {
    expect(criteriaKey(criteria)).toBe(criteriaKey(criteriaFrom(["Preterm infants (born before 37 weeks)", "Reports ROP incidence or prevalence"], ["Case reports", "Animal studies"])));
    expect(criteriaKey(criteria)).not.toBe(criteriaKey(criteriaFrom(["Term infants"], ["Case reports", "Animal studies"])));
  });
});

describe("verifySuggestions", () => {
  it("keeps an include that cites inclusion criteria and quotes the abstract, with the record's own words", () => {
    const [s] = verifySuggestions({ records: [rec({})] }, records, criteria);
    expect(s).toEqual({ referenceId: "r1", suggestion: "include", reason: "Preterm infants with ROP incidence (I1, I2).", criteria: ["I1", "I2"], quote: "the incidence of ROP was 21%" });
  });

  it("keeps an exclude that cites a criterion and quotes the record", () => {
    const [s] = verifySuggestions({ records: [rec({ record: 2, suggestion: "exclude", criteria: ["e2"], reason: "Animal study (E2).", quote: "Neonatal mice were exposed to 75% oxygen" })] }, records, criteria);
    expect(s).toMatchObject({ referenceId: "r2", suggestion: "exclude", criteria: ["E2"] });
  });

  it("turns an include or exclude whose quote is not in the record into unsure", () => {
    const out = verifySuggestions({ records: [
      rec({ quote: "a randomised trial of 2,000 infants" }),
      rec({ record: 2, suggestion: "exclude", criteria: ["E2"], quote: "rats were used" }),
    ] }, records, criteria);
    expect(out.map((s) => [s.suggestion, s.downgradedFrom, s.quote])).toEqual([["unsure", "include", null], ["unsure", "exclude", null]]);
  });

  it("turns a suggestion that cites no real criterion, or an include that cites an exclusion criterion, into unsure", () => {
    const out = verifySuggestions({ records: [
      rec({ criteria: ["I9", "X1"] }),
      rec({ record: 2, suggestion: "exclude", criteria: [], quote: "Neonatal mice were exposed" }),
      rec({ record: 3, suggestion: "include", criteria: ["I1", "E1"], quote: "ROP screening services" }),
    ] }, records, criteria);
    expect(out.map((s) => s.suggestion)).toEqual(["unsure", "unsure", "unsure"]);
    expect(out[0].criteria).toEqual([]);
  });

  it("keeps an unsure as it is, even without a quote", () => {
    const [s] = verifySuggestions({ records: [rec({ record: 3, suggestion: "unsure", criteria: ["I2"], reason: "No abstract to check I2.", quote: "" })] }, records, criteria);
    expect(s).toEqual({ referenceId: "r3", suggestion: "unsure", reason: "No abstract to check I2.", criteria: ["I2"], quote: null });
  });

  it("ignores unknown records and repeats, and returns records in their order", () => {
    const out = verifySuggestions({ records: [rec({ record: 9 }), rec({ record: 2, suggestion: "unsure", quote: "" }), rec({}), rec({ suggestion: "exclude", criteria: ["E1"] })] }, records, criteria);
    expect(out.map((s) => [s.referenceId, s.suggestion])).toEqual([["r1", "include"], ["r2", "unsure"]]);
  });

  it("clips a long reason", () => {
    const [s] = verifySuggestions({ records: [rec({ reason: "word ".repeat(200) })] }, records, criteria);
    expect(s.reason.length).toBeLessThanOrEqual(300);
  });
});

describe("prompt and acceptance", () => {
  it("lists the numbered criteria and wraps the records as untrusted data, marking a missing abstract", () => {
    const u = buildSuggestUser(criteria, records);
    expect(u).toContain("E2 (exclusion): Animal studies");
    expect(u).toContain("Abstract: (no abstract)");
    expect(u.indexOf("Eligibility criteria")).toBeLessThan(u.indexOf("[Record 1]"));
  });
  it("only allows the three suggestion values, and accepting unsure records Maybe", () => {
    expect(SuggestSchema.safeParse({ records: [{ record: 1, suggestion: "maybe", criteria: [], reason: "", quote: "" }] }).success).toBe(false);
    expect(ACCEPT_AS).toEqual({ include: "include", exclude: "exclude", unsure: "maybe" });
  });
});
