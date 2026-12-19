/* eslint-disable @typescript-eslint/no-explicit-any -- stand-in responses are plain objects */
import { describe, expect, it } from "vitest";
import { checkDomain, mapLimit, mapZeroBounce, zeroBounceBatch, zeroBounceCredits } from "../checks";
import { authorByOrcid, factsFrom, institutionFit, orcidOf, recentWorks, searchAuthors } from "../openalex";

const fail = (code: string) => async () => { throw Object.assign(new Error(code), { code }); };
const resolver = (mx: any, a4: any = fail("ENODATA"), a6: any = fail("ENODATA")) => ({ resolveMx: mx, resolve4: a4, resolve6: a6 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("domain check", () => {
  it("accepts a domain with mail servers, or with only an address", async () => {
    expect(await checkDomain("a@uni.ac.ug", resolver(async () => [{ exchange: "mx.uni.ac.ug" }]))).toMatchObject({ ok: true });
    expect(await checkDomain("a@uni.ac.ug", resolver(fail("ENODATA"), async () => ["192.0.2.1"]))).toMatchObject({ ok: true });
  });
  it("rejects a missing domain, a domain with nothing, and a null MX", async () => {
    expect(await checkDomain("a@nowhere.invalid", resolver(fail("ENOTFOUND"), fail("ENOTFOUND"), fail("ENOTFOUND")))).toMatchObject({ ok: false });
    expect(await checkDomain("a@uni.ac.ug", resolver(async () => [{ exchange: "" }]))).toMatchObject({ ok: false });
    expect(await checkDomain("a@bad_domain", resolver(async () => [{ exchange: "mx" }]))).toMatchObject({ ok: false });
  });
  it("says nothing when the lookup itself fails", async () => {
    expect(await checkDomain("a@uni.ac.ug", resolver(fail("ETIMEOUT")))).toMatchObject({ ok: null });
  });
  it("keeps results in order while limiting how many run at once", async () => {
    let running = 0; let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5], 2, async (x) => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 5)); running--; return x * 2; });
    expect(out).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });
});

describe("ZeroBounce", () => {
  it("maps statuses to valid, risky, unknown or invalid", () => {
    expect(mapZeroBounce("valid", "").status).toBe("valid");
    expect(mapZeroBounce("catch-all", "").status).toBe("risky");
    expect(mapZeroBounce("unknown", "greylisted").status).toBe("unknown");
    for (const s of ["invalid", "spamtrap", "abuse", "do_not_mail", "something_new"]) expect(mapZeroBounce(s, null).status).toBe("invalid");
    expect(mapZeroBounce("do_not_mail", "role_based").detail).toBe("ZeroBounce: do_not_mail (role_based)");
  });

  it("sends one batch with the key and a string timeout, and keeps only addresses that were asked about", async () => {
    let sent: any = null;
    const r = await zeroBounceBatch(["a@x.org", "b@y.org"], {
      env: { ZEROBOUNCE_API_KEY: "k1" },
      fetch: (async (url: string, init: RequestInit) => { sent = { url, body: JSON.parse(String(init.body)) }; return json({ email_batch: [
        { address: "A@x.org", status: "valid", sub_status: "" }, { address: "b@y.org", status: "catch-all", sub_status: "" }, { address: "c@z.org", status: "valid" }] }); }) as any,
    });
    expect(sent.url).toBe("https://api.zerobounce.net/v2/validatebatch");
    expect(sent.body).toEqual({ api_key: "k1", timeout: "30", email_batch: [{ email_address: "a@x.org", ip_address: null }, { email_address: "b@y.org", ip_address: null }] });
    expect(r).toEqual({ status: "ok", results: [{ email: "a@x.org", status: "valid", detail: "ZeroBounce: valid" }, { email: "b@y.org", status: "risky", detail: "ZeroBounce: catch-all" }] });
  });

  it("does nothing without a key, and reports a refusal or a bad credit answer", async () => {
    expect(await zeroBounceBatch(["a@x.org"], { env: {} })).toEqual({ status: "not_configured" });
    expect(await zeroBounceBatch(["a@x.org"], { env: { ZEROBOUNCE_API_KEY: "k" }, fetch: (async () => json({}, 500)) as any })).toMatchObject({ status: "failed" });
    expect(await zeroBounceCredits({ env: { ZEROBOUNCE_API_KEY: "k" }, fetch: (async () => json({ Credits: "1234" })) as any })).toBe(1234);
    expect(await zeroBounceCredits({ env: { ZEROBOUNCE_API_KEY: "k" }, fetch: (async () => json({ Credits: "-1" })) as any })).toBeNull();
    expect(await zeroBounceCredits({ env: {} })).toBeNull();
  });
});

describe("OpenAlex", () => {
  const author = (over: any = {}) => ({ id: "https://openalex.org/A5000000001", display_name: "Jane Doe", orcid: "https://orcid.org/0000-0002-1825-0097", works_count: 14,
    last_known_institutions: [{ display_name: "Makerere University", country_code: "UG" }], ...over });

  it("reads an ORCID only from an ORCID link", () => {
    expect(orcidOf("https://orcid.org/0000-0002-1825-009x")).toBe("0000-0002-1825-009X");
    expect(orcidOf("https://example.org/0000-0002-1825-0097")).toBeNull();
  });

  it("uses an ORCID lookup only when the record carries the same ORCID, and sends the key when there is one", async () => {
    let headers: any = null; let url = "";
    const ok = await authorByOrcid("0000-0002-1825-0097", { env: { OPENALEX_API_KEY: "ok1" }, fetch: (async (u: string, init: RequestInit) => { url = u; headers = init.headers; return json(author()); }) as any });
    expect(url).toContain("/authors/orcid:0000-0002-1825-0097");
    expect(headers.Authorization).toBe("Bearer ok1");
    expect(ok).toMatchObject({ status: "ok", value: { id: "A5000000001", name: "Jane Doe", works: 14, institutions: [{ name: "Makerere University", country: "UG" }] } });
    const other = await authorByOrcid("0000-0002-1825-0097", { env: {}, fetch: (async () => json(author({ orcid: "https://orcid.org/0000-0001-0000-0000" }))) as any });
    expect(other).toEqual({ status: "ok", value: null });
    expect(await authorByOrcid("0000-0002-1825-0097", { env: {}, fetch: (async () => json({}, 404)) as any })).toEqual({ status: "ok", value: null });
    expect(await authorByOrcid("0000-0002-1825-0097", { env: {}, fetch: (async () => json({}, 429)) as any })).toMatchObject({ status: "failed" });
  });

  it("ranks name-search candidates by institution, and never searches a single word", async () => {
    const results = [author({ id: "https://openalex.org/A5000000002", works_count: 90, last_known_institutions: [{ display_name: "Harvard University", country_code: "US" }] }),
      author({ id: "https://openalex.org/A5000000003", works_count: 3, last_known_institutions: [{ display_name: "Mulago Hospital", country_code: "UG" }] }), author()];
    const r = await searchAuthors("Jane Doe", "Makerere University College of Health Sciences", "UG", { env: {}, fetch: (async () => json({ results })) as any });
    if (r.status !== "ok") throw new Error(r.error);
    expect(r.value.map((a) => [a.id, a.fit])).toEqual([["A5000000001", "match"], ["A5000000003", "country"], ["A5000000002", "none"]]);
    expect(await searchAuthors("Jane", null, null, { env: {}, fetch: (async () => { throw new Error("should not search"); }) as any })).toEqual({ status: "ok", value: [] });
    expect(institutionFit({ id: "A1", name: "x", orcid: null, works: 0, institutions: [{ name: "University of Nairobi", country: "KE" }] }, "University of Ghana", "GH")).toBe("none");
  });

  it("turns recent works into verified facts with a link, preferring the DOI", async () => {
    const r = await recentWorks("A5000000001", 3, { env: {}, fetch: (async () => json({ results: [
      { id: "https://openalex.org/W1", doi: "https://doi.org/10.1/abc", display_name: "Trachoma <i>in</i> Uganda", publication_year: 2025, primary_location: { landing_page_url: "https://journal.org/a" } },
      { id: "https://openalex.org/W2", doi: null, display_name: "Second", publication_year: 2024, primary_location: { landing_page_url: "javascript:alert(1)" } },
      { id: "https://openalex.org/W3", doi: null, display_name: "", publication_year: 2023 }] })) as any });
    if (r.status !== "ok") throw new Error(r.error);
    expect(factsFrom(r.value)).toEqual([
      { category: "publication", text: "Trachoma in Uganda (2025)", source_url: "https://doi.org/10.1/abc" },
      { category: "publication", text: "Second (2024)", source_url: "https://openalex.org/W2" },
    ]);
  });
});
