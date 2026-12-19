import { promises as dns } from "node:dns";
import type { Verification } from "./types";

// Address checks for the lead engine. The domain check is free and runs first; the mailbox check is ZeroBounce's paid service and is
// only used for leads worth contacting (the database picks them). Nothing here sends email.

export type DomainResult = { ok: boolean; detail: string } | { ok: null; detail: string };
type Resolver = { resolveMx: (d: string) => Promise<{ exchange: string }[]>; resolve4: (d: string) => Promise<string[]>; resolve6: (d: string) => Promise<string[]> };
const MISSING = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);
const code = (e: unknown) => (e as { code?: string })?.code ?? "";

/**
 * Can the address's domain receive mail? Yes when it has mail servers (MX records), or, failing those, an address record (mail then
 * goes to the domain itself). No when the domain does not exist, has neither, or says it takes no mail ("null MX", a single "." server).
 * ok null means the lookup failed for another reason (a timeout, a server error) and says nothing; the lead is left for next time.
 */
export async function checkDomain(email: string, resolver: Resolver = dns): Promise<DomainResult> {
  const domain = (email.split("@")[1] ?? "").toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return { ok: false, detail: "The domain is not valid." };
  try {
    const mx = await resolver.resolveMx(domain);
    if (mx.length === 1 && (mx[0].exchange === "" || mx[0].exchange === ".")) return { ok: false, detail: "The domain says it does not accept email." };
    if (mx.length > 0) return { ok: true, detail: "The domain has mail servers." };
  } catch (e) {
    if (!MISSING.has(code(e))) return { ok: null, detail: `Lookup failed (${code(e) || "error"}).` };
  }
  for (const look of [resolver.resolve4, resolver.resolve6]) {
    try { if ((await look.call(resolver, domain)).length > 0) return { ok: true, detail: "The domain has no mail servers but has an address." }; }
    catch (e) { if (!MISSING.has(code(e))) return { ok: null, detail: `Lookup failed (${code(e) || "error"}).` }; }
  }
  return { ok: false, detail: "The domain does not exist or cannot receive email." };
}

/** Runs fn over items, at most `limit` at a time, keeping the order of the results. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ZeroBounce: https://www.zerobounce.net/docs/email-validation-api-quickstart/v2-batch-validate-emails (up to 200 per request).
const ZB = "https://api.zerobounce.net/v2";
export const ZB_BATCH = 200;

/** ZeroBounce's status, in the four the lead engine keeps. Spam traps, known complainers and "do not mail" addresses count as invalid. */
export function mapZeroBounce(status: string, sub: string | null | undefined): { status: Exclude<Verification, "unverified">; detail: string } {
  const detail = `ZeroBounce: ${status}${sub ? ` (${sub})` : ""}`.slice(0, 200);
  switch (status) {
    case "valid": return { status: "valid", detail };
    case "catch-all": return { status: "risky", detail };
    case "unknown": return { status: "unknown", detail };
    default: return { status: "invalid", detail };
  }
}

export type MailboxResult = { email: string; status: Exclude<Verification, "unverified">; detail: string };
export type MailboxBatch = { status: "ok"; results: MailboxResult[] } | { status: "not_configured" } | { status: "failed"; error: string };

export async function zeroBounceBatch(emails: string[], deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {}): Promise<MailboxBatch> {
  const key = (deps.env ?? process.env).ZEROBOUNCE_API_KEY?.trim();
  if (!key) return { status: "not_configured" };
  if (emails.length === 0) return { status: "ok", results: [] };
  if (emails.length > ZB_BATCH) return { status: "failed", error: `At most ${ZB_BATCH} addresses per request` };
  try {
    const res = await (deps.fetch ?? fetch)(`${ZB}/validatebatch`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: key, timeout: "30", email_batch: emails.map((e) => ({ email_address: e, ip_address: null })) }),
      signal: AbortSignal.timeout(80_000),
    });
    if (!res.ok) return { status: "failed", error: `ZeroBounce responded ${res.status}` };
    const body = (await res.json().catch(() => null)) as { email_batch?: { address?: string; status?: string; sub_status?: string }[]; errors?: { error?: string }[] } | null;
    if (!body || !Array.isArray(body.email_batch)) return { status: "failed", error: body?.errors?.[0]?.error?.slice(0, 160) ?? "ZeroBounce sent no results" };
    const wanted = new Set(emails.map((e) => e.toLowerCase()));
    const results = body.email_batch
      .filter((r) => typeof r.address === "string" && typeof r.status === "string" && wanted.has(r.address.toLowerCase()))
      .map((r) => ({ email: r.address!.toLowerCase(), ...mapZeroBounce(r.status!, r.sub_status) }));
    return { status: "ok", results };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 160) : "Network error" };
  }
}

/** Credits left on the ZeroBounce account, or null when it cannot be read (no key, a wrong key, the service unreachable). */
export async function zeroBounceCredits(deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {}): Promise<number | null> {
  const key = (deps.env ?? process.env).ZEROBOUNCE_API_KEY?.trim();
  if (!key) return null;
  try {
    const res = await (deps.fetch ?? fetch)(`${ZB}/getcredits?api_key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!res.ok) return null;
    const n = Number(((await res.json().catch(() => null)) as { Credits?: unknown } | null)?.Credits);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch { return null; }
}
