import { describe, expect, it } from "vitest";
import { countryCode, isGenericAddress, parseCsv, positionOf, prepareImport } from "../import";
import { scoreLead, type ScoreInput } from "../score";

const base: ScoreInput = { email: "a.n@mak.ac.ug", position: "masters_student", source_kind: "csv", facts: [] };

describe("lead score", () => {
  it("gives nothing for an email address alone", () => {
    const r = scoreLead({ email: "someone@gmail.com", position: "other", source_kind: "other", facts: [] });
    expect(r.score).toBeLessThanOrEqual(1);
    expect(r.breakdown).toEqual({ activity: 0, role: 0, need: 0, institution: 0, contact: 1 });
  });

  it("counts verified research fully, reported research at half and inferred research not at all", () => {
    const v = scoreLead({ ...base, facts: [{ kind: "verified", category: "publication" }, { kind: "verified", category: "project" }, { kind: "verified", category: "publication" }] });
    const r = scoreLead({ ...base, facts: [{ kind: "reported", category: "publication" }, { kind: "reported", category: "project" }] });
    const i = scoreLead({ ...base, facts: [{ kind: "inferred", category: "publication" }, { kind: "inferred", category: "publication" }, { kind: "inferred", category: "publication" }] });
    expect(v.breakdown.activity).toBe(25);
    expect(r.breakdown.activity).toBe(13);
    expect(i.breakdown.activity).toBe(0);
  });

  it("ignores inferred interests when judging the need for ToProt", () => {
    const withInferred = scoreLead({ ...base, position: "other", facts: [{ kind: "inferred", category: "interest", text: "clinical trial protocols in public health" }] });
    const withReported = scoreLead({ ...base, position: "other", facts: [{ kind: "reported", category: "interest", text: "clinical trial protocols in public health" }] });
    expect(withInferred.breakdown.need).toBe(0);
    expect(withReported.breakdown.need).toBe(10);
  });

  it("scores a well-documented postgraduate health researcher as high priority, within each limit", () => {
    const r = scoreLead({
      email: "jane@mak.ac.ug", position: "phd_candidate", discipline: "Epidemiology", research_interests: "survey design and statistical analysis",
      institution: "Makerere University School of Public Health", country: "UG", source_ref: "https://example.org/record/1", source_kind: "form",
      verification_status: "valid", facts: [{ kind: "verified", category: "publication" }, { kind: "verified", category: "publication" }, { kind: "verified", category: "project" }],
    });
    expect(r.breakdown).toEqual({ activity: 25, role: 20, need: 25, institution: 15, contact: 15 });
    expect(r.score).toBe(100);
  });
});

describe("CSV import", () => {
  it("reads quoted fields, commas, doubled quotes and line breaks", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n"two\nlines",z\n\n')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["two\nlines", "z"]]);
  });

  it("recognises office addresses, countries and positions", () => {
    expect(isGenericAddress("info@uni.ac.ug")).toBe(true);
    expect(isGenericAddress("registrar2@uni.ac.ug")).toBe(true);
    expect(isGenericAddress("jane.doe@uni.ac.ug")).toBe(false);
    expect(countryCode("Uganda")).toBe("UG");
    expect(countryCode("ke")).toBe("KE");
    expect(countryCode("Atlantis")).toBeNull();
    expect(positionOf("MMed resident")).toBe("masters_student");
    expect(positionOf("PhD candidate")).toBe("phd_candidate");
    expect(positionOf("Senior Lecturer")).toBe("lecturer_supervisor");
    expect(positionOf("Chef")).toBe("other");
  });

  it("skips bad, office, repeated and unlawful rows, and keeps facts honest", () => {
    const csv = [
      "Email,Name,Institution,Country,Role,Discipline,Lawful Basis,Consent Date,Publications,Evidence URL",
      "Jane@Mak.ac.ug,Jane Doe,Makerere University,Uganda,PhD student,Epidemiology,,2026-11-02,Paper one; Paper two,https://example.org/jane",
      "info@mak.ac.ug,Office,,,,,,,,",
      "jane@mak.ac.ug,Jane again,,,,,,,,",
      "not-an-email,,,,,,,,,",
      "tom@uon.ac.ke,Tom,University of Nairobi,KE,MSc student,Nursing,legitimate interest,,Thesis on care,",
      "amy@x.org,Amy,,,,,purchased,,,",
    ].join("\n");
    const p = prepareImport(csv, { defaultBasis: "consent", sourceKind: "csv", maxRows: 100 });
    if ("error" in p) throw new Error(p.error);
    expect(p.skipped).toEqual({ invalid_email: 1, generic: 1, duplicate_in_file: 1, bad_basis: 1 });
    expect(p.rows.map((r) => r.email)).toEqual(["jane@mak.ac.ug", "tom@uon.ac.ke"]);
    const [jane, tom] = p.rows;
    expect(jane).toMatchObject({ country: "UG", position: "phd_candidate", lawful_basis: "consent", consent_at: "2026-11-02T00:00:00.000Z" });
    expect(jane.facts.every((f) => f.kind === "verified" && f.source_url === "https://example.org/jane")).toBe(true);
    expect(tom).toMatchObject({ country: "KE", position: "masters_student", lawful_basis: "legitimate_interest", consent_at: null });
    expect(tom.facts).toEqual([{ kind: "reported", category: "publication", text: "Thesis on care", source_url: null }]);
    expect(jane.score).toBeGreaterThan(tom.score);
  });

  it("refuses a file without an email column or with too many rows", () => {
    expect(prepareImport("name\nJane", { defaultBasis: "consent", sourceKind: "csv", maxRows: 10 })).toHaveProperty("error");
    expect(prepareImport("email\na@b.co\nc@d.co", { defaultBasis: "consent", sourceKind: "csv", maxRows: 1 })).toHaveProperty("error");
  });
});
