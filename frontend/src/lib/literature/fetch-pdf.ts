// Server only. Downloads a free PDF that a full-text lookup returned, with the guards a server fetching an outside address
// needs: http(s) only, no address on a private or local network (checked again after every redirect, and after the name is
// resolved), a size limit enforced while reading, and the file must really be a PDF. The address itself always comes from a
// full-text lookup made on the server, never from the browser.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class PdfFetchError extends Error {
  constructor(message: string, public kind: "blocked" | "unreachable" | "not_pdf" | "too_large" | "http") { super(message); }
}

/** Addresses on private, local, link-local or otherwise special networks, which a server must never be sent to. */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0);
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateAddress(mapped[1]);
    return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") || /^fe[89ab]/.test(s) || s.startsWith("ff");
  }
  return true;
}

type Resolver = (host: string) => Promise<string[]>;
const resolveAll: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Whether an address may be fetched: http(s) on the default port, no credentials, and a name that resolves only to public addresses. */
export async function publicUrl(raw: string, resolve: Resolver = resolveAll): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new PdfFetchError("That address is not valid.", "blocked"); }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || (u.port && u.port !== "443" && u.port !== "80")) throw new PdfFetchError("That address cannot be fetched.", "blocked");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new PdfFetchError("That address cannot be fetched.", "blocked");
  let addrs: string[];
  if (isIP(host)) addrs = [host];
  else { try { addrs = await resolve(host); } catch { throw new PdfFetchError("The site holding the PDF could not be found.", "unreachable"); } }
  if (!addrs.length || addrs.some(isPrivateAddress)) throw new PdfFetchError("That address cannot be fetched.", "blocked");
  return u;
}

const MAX_REDIRECTS = 5;

/**
 * Downloads a PDF. Redirects are followed by hand (up to five), each one checked like the first address. The body is read up
 * to `maxBytes` and the download stopped beyond it; what arrives must start with "%PDF-" and must not be declared as a web page.
 */
export async function fetchPdf(url: string, opts: { maxBytes: number; fetch?: typeof fetch; resolve?: Resolver; timeoutMs?: number }): Promise<Uint8Array> {
  const f = opts.fetch ?? fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 25000);
  try {
    let current = await publicUrl(url, opts.resolve);
    for (let hop = 0; ; hop++) {
      let res: Response;
      try {
        res = await f(current.toString(), { redirect: "manual", signal: ctl.signal, cache: "no-store", headers: { Accept: "application/pdf,*/*;q=0.5", "User-Agent": "ToProt/1.0 (https://www.toprot.org; research reference tool)" } });
      } catch (e) {
        throw new PdfFetchError((e as Error).name === "AbortError" ? "The site holding the PDF did not respond in time." : "The site holding the PDF could not be reached.", "unreachable");
      }
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        if (hop >= MAX_REDIRECTS) throw new PdfFetchError("The PDF's address redirected too many times.", "unreachable");
        current = await publicUrl(new URL(res.headers.get("location")!, current).toString(), opts.resolve);
        continue;
      }
      if (!res.ok) throw new PdfFetchError(`The site holding the PDF returned an error (${res.status}).`, "http");
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (/text\/html|application\/xhtml/.test(type)) throw new PdfFetchError("The address gave a web page, not a PDF. Open the free version and download it there.", "not_pdf");
      const declared = Number(res.headers.get("content-length") ?? "");
      if (Number.isFinite(declared) && declared > opts.maxBytes) throw new PdfFetchError("too large", "too_large");
      const bytes = await readCapped(res, opts.maxBytes);
      if (!(bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d)) {
        throw new PdfFetchError("The file at that address is not a PDF. Open the free version and download it there.", "not_pdf");
      }
      return bytes;
    }
  } finally { clearTimeout(timer); }
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  if (!res.body) {
    const all = new Uint8Array(await res.arrayBuffer());
    if (all.length > max) throw new PdfFetchError("too large", "too_large");
    return all;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { await reader.cancel().catch(() => {}); throw new PdfFetchError("too large", "too_large"); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
