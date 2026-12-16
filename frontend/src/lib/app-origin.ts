import { headers } from "next/headers";
import { SITE_URL } from "@/lib/site";

/**
 * The address to build our own links on, such as the links in sign-up and password reset emails.
 *
 * Production sets NEXT_PUBLIC_SITE_URL (see docs/LAUNCH_CHECKLIST.md), so links always point at the real site. Where it is not set (local
 * development, preview deployments) the host this request was served on is used, so a link opens the same environment. The browser's
 * Origin header is never used: it is whatever the client says. A route handler passes its request's headers; elsewhere they are read from
 * the current request.
 */
export async function appOrigin(requestHeaders?: Headers): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL) return SITE_URL;
  const h = requestHeaders ?? await headers();
  return originFromHost(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto")) ?? SITE_URL;
}

/** `https://host` from a Host header, or null when it is not a plain host name with an optional port. */
export function originFromHost(host: string | null, proto: string | null): string | null {
  const name = host?.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9.-]+(?::\d{1,5})?$/.test(name)) return null;
  const local = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(name);
  const scheme = proto?.split(",")[0]?.trim() === "http" || (local && !proto) ? "http" : "https";
  return `${scheme}://${name}`;
}
