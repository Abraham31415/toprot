// Campaign tags from a link. No Node-only imports, so the browser tracker can use it too.

export type Utm = { source: string | null; medium: string | null; campaign: string | null };
const UTM_OK = /^[A-Za-z0-9 _.\-+%]{1,60}$/;
/**
 * Campaign tags from a query string. Anything that is not a short plain label is dropped. A Google Ads click tag (gclid, gbraid or
 * wbraid) with no utm_source counts as source "google", medium "cpc"; the tag's value itself is never kept.
 */
export function parseUtm(search: unknown): Utm {
  const p = new URLSearchParams(typeof search === "string" ? search.slice(0, 600) : "");
  const get = (k: string) => { const v = p.get(k)?.trim(); return v && UTM_OK.test(v) ? v.toLowerCase().slice(0, 60) : null; };
  const out = { source: get("utm_source"), medium: get("utm_medium"), campaign: get("utm_campaign") };
  if (!out.source && ["gclid", "gbraid", "wbraid"].some((k) => p.get(k))) return { ...out, source: "google", medium: out.medium ?? "cpc" };
  return out;
}

/** True when a query string carries campaign tags or a Google Ads click tag. */
export const hasCampaignTags = (search: unknown): boolean => { const u = parseUtm(search); return !!(u.source || u.campaign); };
