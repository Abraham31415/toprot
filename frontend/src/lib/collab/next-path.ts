/**
 * Areas that need a signed-in account. The proxy (lib/supabase/middleware.ts) sends signed-out visitors of these to /login?next=<page>, so
 * they come back to the page they asked for. The admin console is left out on purpose: it has its own sign-in and two-step check.
 */
export const LOGIN_REQUIRED_SECTIONS = [
  "account", "ai-usage", "assistant", "billing", "dashboard", "data-studio", "library", "notifications", "shared", "studies", "supervisor",
  "teams", "writing",
] as const;

/** Pages a sign-in may return to: the areas above, plus public tools that do more when signed in. Anything else goes to the usual landing page. */
export const RETURN_SECTIONS = [...LOGIN_REQUIRED_SECTIONS, "calculator", "citations", "resources", "tools"] as const;

const SECTIONS = new Set<string>(RETURN_SECTIONS);
const LOGIN_REQUIRED = new Set<string>(LOGIN_REQUIRED_SECTIONS);

/** Whether a path is in an area that needs a signed-in account (see LOGIN_REQUIRED_SECTIONS). */
export const needsLogin = (pathname: string): boolean => LOGIN_REQUIRED.has(pathname.split("/")[1] ?? "");
const MAX_LENGTH = 2000;
const BASE = "https://next-path.invalid";

/**
 * A post-sign-in destination from a query string or form, accepted only when it is a path on this site inside a signed-in area (plus our
 * own invitation links and the password reset page). Returns the normalised path and query, or null. Never returns anything that a
 * browser could read as another host (`//x`, `/\x`, `/@x`, encoded slashes) or a path that `..` would move elsewhere.
 */
export function safeNext(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_LENGTH) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try { url = new URL(value, BASE); } catch { return null; }
  if (url.origin !== BASE) return null;
  const path = url.pathname;
  // The path must already be in its normal form: no dot segments, no encoded slashes or backslashes.
  if (!value.startsWith(path) || /%2f|%5c/i.test(path) || path.split("/").some((s) => s === "." || s === "..")) return null;

  if (/^\/invite\/[0-9a-f]{64}$/.test(path)) return path;
  if (path === "/reset-password") return path;
  // The Literature Explorer, with its search in the query string as URLSearchParams writes it (letters, digits and * - . _ + % & =).
  if (path === "/literature") return /^\/literature(\?[A-Za-z0-9*\-._+%&=]*)?$/.test(value) ? value : null;
  const section = path.split("/")[1] ?? "";
  if (!SECTIONS.has(section)) return null;
  return path + url.search;
}

/** The Literature Explorer's address with save=1 added, so the save panel opens again after signing in. */
export function literatureReturnPath(search: string): string {
  const q = new URLSearchParams(search);
  q.set("save", "1");
  return `/literature?${q.toString()}`;
}
