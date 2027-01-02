// What a person was doing when a page asked them to sign in, kept in this browser while they sign in with Google, Microsoft or ORCID,
// or confirm a new account from its email, so that the page can carry on when they come back to it. Nothing here is sent anywhere.
//
// It is kept for the same page only, used once, and forgotten after a day. localStorage rather than sessionStorage, because a confirmation
// email is often opened in a new tab.

const KEY = "tp_resume";
const MAX_AGE_MS = 24 * 60 * 60_000;

type Saved = { key: string; path: string; data: unknown; at: number };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };

/** Keeps `data` for the page at `path` (the current page by default), replacing anything kept before. */
export function saveResume(key: string, data: unknown, path = typeof window === "undefined" ? "" : window.location.pathname, s = store()): void {
  try { s?.setItem(KEY, JSON.stringify({ key, path, data, at: Date.now() } satisfies Saved)); } catch { /* storage full or off */ }
}

/** What was kept for `key` on this page, once: it is removed when read. Null when there is none, it is for another page, or it is old. */
export function takeResume<T = unknown>(key: string, path = typeof window === "undefined" ? "" : window.location.pathname, s = store(), now = Date.now()): T | null {
  if (!s) return null;
  let saved: Saved | null = null;
  try { saved = JSON.parse(s.getItem(KEY) ?? "null") as Saved | null; } catch { saved = null; }
  if (!saved || typeof saved !== "object" || saved.key !== key) return null;
  try { s.removeItem(KEY); } catch { /* storage off */ }
  if (saved.path !== path || typeof saved.at !== "number" || now - saved.at > MAX_AGE_MS || now < saved.at - 60_000) return null;
  return (saved.data ?? null) as T | null;
}

/** The page to come back to: where the person is now, with its query (a search, a tab). */
export function herePath(): string {
  return typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
}
