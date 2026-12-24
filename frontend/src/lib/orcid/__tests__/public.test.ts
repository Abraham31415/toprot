import { describe, expect, it, vi } from "vitest";
import record from "./fixtures/record.json";
import { fetchPublicRecord, parsePerson, parseWorks, publicVerifiedEmail } from "../public";

const ID = "0000-0002-1825-0097";

describe("ORCID public record", () => {
  it("reads the name and the current employer, with the department and country", () => {
    expect(parsePerson(ID, record)).toEqual({ orcid: ID, name: "Josiah Carberry", affiliation: "Department of Psychoceramics, Brown University, Providence, United States" });
  });
  it("prefers the published (credit) name and copes with an empty record", () => {
    const r = { person: { name: { "credit-name": { value: "J. S. Carberry" }, "given-names": { value: "Josiah" } } } };
    expect(parsePerson(ID, r)).toEqual({ orcid: ID, name: "J. S. Carberry", affiliation: null });
    expect(parsePerson(ID, {})).toEqual({ orcid: ID, name: null, affiliation: null });
    expect(parsePerson(ID, null)).toEqual({ orcid: ID, name: null, affiliation: null });
  });
  it("lists works newest first, with only the work's own DOI and PubMed ID", () => {
    expect(parseWorks(record)).toEqual([
      { putCode: "1002", title: "A chapter in a book", year: 2015, journal: null, doi: null, pmid: null, type: "book-chapter" },
      { putCode: "1001", title: "Toward a Unified Theory of High-Energy Metaphysics", year: 2008, journal: "Journal of Psychoceramics", doi: "10.5555/12345678", pmid: "12345678", type: "journal-article" },
    ]);
    expect(parseWorks({})).toEqual([]);
  });
  it("asks the public API without a token when ORCID is not set up, and treats a missing record as none", async () => {
    vi.stubEnv("ORCID_CLIENT_ID", ""); vi.stubEnv("ORCID_CLIENT_SECRET", "");
    const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe(`https://pub.orcid.org/v3.0/${ID}/record`);
      expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
      return new Response(JSON.stringify(record), { status: 200 });
    });
    expect(await fetchPublicRecord(ID, f as unknown as typeof fetch)).toEqual(record);
    expect(await fetchPublicRecord(ID, (async () => new Response("", { status: 404 })) as unknown as typeof fetch)).toBeNull();
    await expect(fetchPublicRecord(ID, (async () => new Response("", { status: 503 })) as unknown as typeof fetch)).rejects.toThrow();
    expect(await fetchPublicRecord("1234", f as unknown as typeof fetch)).toBeNull();
    vi.unstubAllEnvs();
  });
  it("uses a read-public token when ORCID is set up", async () => {
    vi.stubEnv("ORCID_CLIENT_ID", "APP-X"); vi.stubEnv("ORCID_CLIENT_SECRET", "secret");
    const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/oauth/token")) {
        expect(String(init?.body)).toContain("scope=%2Fread-public");
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 631138518 }), { status: 200 });
      }
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
      return new Response(JSON.stringify(record), { status: 200 });
    });
    await fetchPublicRecord(ID, f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });
  it("takes only a verified, public email", () => {
    expect(publicVerifiedEmail({ person: { emails: { email: [{ email: "a@b.org", verified: false }, { email: "C@D.org", verified: true, visibility: "public" }] } } })).toBe("c@d.org");
    expect(publicVerifiedEmail({ person: { emails: { email: [{ email: "c@d.org", verified: true, visibility: "limited" }] } } })).toBeNull();
    expect(publicVerifiedEmail(record)).toBeNull();
  });
});
