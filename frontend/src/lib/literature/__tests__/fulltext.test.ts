import { describe, expect, it } from "vitest";
import { FullTextError, cleanProxyPrefix, copyLabel, findFreeCopies, parseUnpaywall, proxiedLink, unpaywallUrl } from "../fulltext";
import { PdfFetchError, fetchPdf, isPrivateAddress, publicUrl } from "../fetch-pdf";

const UNPAYWALL = {
  doi: "10.1000/xyz", is_oa: true,
  best_oa_location: { url: "https://repo.example.org/1.pdf", url_for_pdf: "https://repo.example.org/1.pdf", url_for_landing_page: "https://repo.example.org/1", host_type: "repository", version: "acceptedVersion", license: "cc-by" },
  oa_locations: [
    { url: "https://repo.example.org/1.pdf", url_for_pdf: "https://repo.example.org/1.pdf", url_for_landing_page: "https://repo.example.org/1", host_type: "repository", version: "acceptedVersion", license: "cc-by" },
    { url: "https://publisher.example.com/a", url_for_pdf: null, url_for_landing_page: "https://publisher.example.com/a", host_type: "publisher", version: "publishedVersion", license: null },
    { url: "javascript:alert(1)", url_for_pdf: "ftp://x/y.pdf", url_for_landing_page: null, host_type: "repository", version: null },
  ],
};

describe("Unpaywall", () => {
  it("lists each free copy once, the best first, and drops addresses that are not web links", () => {
    expect(parseUnpaywall(UNPAYWALL)).toEqual([
      { url: "https://repo.example.org/1", pdfUrl: "https://repo.example.org/1.pdf", host: "repository", version: "accepted", license: "cc-by" },
      { url: "https://publisher.example.com/a", host: "publisher", version: "published" },
    ]);
    expect(parseUnpaywall({ is_oa: false, best_oa_location: null, oa_locations: [] })).toEqual([]);
  });
  it("labels a copy by what and where it is", () => {
    const [repo, pub] = parseUnpaywall(UNPAYWALL);
    expect(copyLabel(repo)).toBe("PDF in a repository, accepted manuscript");
    expect(copyLabel(pub)).toBe("Free copy from the publisher, published version");
  });
  it("asks by DOI with the contact address, and treats an unknown DOI as having no free copy", async () => {
    const asked: string[] = [];
    const f = (async (url: string) => { asked.push(url); return new Response(url.includes("missing") ? "{}" : JSON.stringify(UNPAYWALL), { status: url.includes("missing") ? 404 : 200 }); }) as unknown as typeof fetch;
    expect(await findFreeCopies("https://doi.org/10.1000/XYZ", { email: "a@b.org", fetch: f })).toHaveLength(2);
    expect(asked[0]).toBe(unpaywallUrl("10.1000/xyz", "a@b.org"));
    expect(asked[0]).toBe("https://api.unpaywall.org/v2/10.1000%2Fxyz?email=a%40b.org");
    expect(await findFreeCopies("10.1000/missing", { email: "a@b.org", fetch: f })).toEqual([]);
  });
  it("refuses without a contact address or a DOI, and reports a busy service", async () => {
    await expect(findFreeCopies("10.1000/x", {})).rejects.toMatchObject({ status: 503 });
    await expect(findFreeCopies("not a doi", { email: "a@b.org" })).rejects.toBeInstanceOf(FullTextError);
    const busy = (async () => new Response("", { status: 429 })) as unknown as typeof fetch;
    await expect(findFreeCopies("10.1000/x", { email: "a@b.org", fetch: busy })).rejects.toMatchObject({ status: 429 });
  });
});

describe("library links", () => {
  it("accepts an https prefix and refuses anything else", () => {
    expect(cleanProxyPrefix(" https://proxy.example.edu/login?url= ")).toBe("https://proxy.example.edu/login?url=");
    expect(cleanProxyPrefix("http://proxy.example.edu/login?url=")).toBeNull();
    expect(cleanProxyPrefix("javascript:alert(1)")).toBeNull();
    expect(cleanProxyPrefix("https://user:pw@proxy.example.edu/")).toBeNull();
    expect(cleanProxyPrefix("https://proxy example.edu/")).toBeNull();
    expect(cleanProxyPrefix(`https://x.org/${"a".repeat(500)}`)).toBeNull();
  });
  it("adds the paper's DOI link to an EZproxy prefix, or fills in {url} and {doi}", () => {
    expect(proxiedLink("https://proxy.example.edu/login?url=", "10.1000/xyz")).toBe("https://proxy.example.edu/login?url=https://doi.org/10.1000/xyz");
    expect(proxiedLink("https://go.example.edu/r?target={url}", "10.1000/xyz")).toBe("https://go.example.edu/r?target=https%3A%2F%2Fdoi.org%2F10.1000%2Fxyz");
    expect(proxiedLink("https://doi-org.proxy.example.edu/{doi}", "doi:10.1000/XYZ")).toBe("https://doi-org.proxy.example.edu/10.1000/xyz");
    expect(proxiedLink("https://proxy.example.edu/login?url=", "nonsense")).toBeNull();
  });
});

describe("downloading a free PDF", () => {
  const resolve = async (host: string) => (host === "inside.example.org" ? ["10.0.0.5"] : ["93.184.216.34"]);
  const PDF = new TextEncoder().encode("%PDF-1.7\n...");
  const site = (routes: Record<string, () => Response>) => (async (url: string) => (routes[url] ?? (() => new Response("", { status: 404 })))()) as unknown as typeof fetch;

  it("knows private and local addresses", () => {
    for (const ip of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.20.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700::1111"]) expect(isPrivateAddress(ip)).toBe(false);
  });
  it("refuses addresses that are not public web addresses", async () => {
    for (const u of ["file:///etc/passwd", "http://localhost/x.pdf", "http://169.254.169.254/latest", "https://inside.example.org/x.pdf", "https://a:b@repo.example.org/x.pdf", "https://repo.example.org:8443/x.pdf"]) {
      await expect(publicUrl(u, resolve)).rejects.toMatchObject({ kind: "blocked" });
    }
    expect((await publicUrl("https://repo.example.org/x.pdf", resolve)).hostname).toBe("repo.example.org");
  });
  it("follows redirects, checking each address, and returns the PDF", async () => {
    const f = site({
      "https://repo.example.org/1.pdf": () => new Response(null, { status: 302, headers: { location: "/files/1.pdf" } }),
      "https://repo.example.org/files/1.pdf": () => new Response(PDF, { headers: { "content-type": "application/pdf" } }),
    });
    expect(await fetchPdf("https://repo.example.org/1.pdf", { maxBytes: 1000, fetch: f, resolve })).toEqual(PDF);
    const sneaky = site({ "https://repo.example.org/1.pdf": () => new Response(null, { status: 301, headers: { location: "https://inside.example.org/secret" } }) });
    await expect(fetchPdf("https://repo.example.org/1.pdf", { maxBytes: 1000, fetch: sneaky, resolve })).rejects.toMatchObject({ kind: "blocked" });
  });
  it("refuses a web page, a file that is not a PDF, and a file over the limit", async () => {
    const page = site({ "https://repo.example.org/1.pdf": () => new Response("<html>", { headers: { "content-type": "text/html" } }) });
    await expect(fetchPdf("https://repo.example.org/1.pdf", { maxBytes: 1000, fetch: page, resolve })).rejects.toMatchObject({ kind: "not_pdf" });
    const fake = site({ "https://repo.example.org/1.pdf": () => new Response("GIF89a", { headers: { "content-type": "application/pdf" } }) });
    await expect(fetchPdf("https://repo.example.org/1.pdf", { maxBytes: 1000, fetch: fake, resolve })).rejects.toBeInstanceOf(PdfFetchError);
    const big = site({ "https://repo.example.org/1.pdf": () => new Response(new Uint8Array(5000).fill(0x25), { headers: { "content-type": "application/pdf" } }) });
    await expect(fetchPdf("https://repo.example.org/1.pdf", { maxBytes: 1000, fetch: big, resolve })).rejects.toMatchObject({ kind: "too_large" });
    const declared = site({ "https://repo.example.org/1.pdf": () => new Response(PDF, { headers: { "content-type": "application/pdf", "content-length": "99999" } }) });
    await expect(fetchPdf("https://repo.example.org/1.pdf", { maxBytes: 1000, fetch: declared, resolve })).rejects.toMatchObject({ kind: "too_large" });
  });
});
