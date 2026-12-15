// Server only. A route that acts with the user's cookies must refuse requests started by another site (cross-site request forgery).
// Server actions check this themselves; a route handler has to. The browser always sends Origin on a POST made with fetch.

export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try { host = new URL(origin).host; } catch { return false; }
  const expected = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host") || new URL(req.url).host;
  return host.toLowerCase() === expected.toLowerCase();
}
