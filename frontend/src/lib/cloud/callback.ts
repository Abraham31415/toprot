import type { SupabaseClient } from "@supabase/supabase-js";
import { accountInfo, CloudError, decodeState, exchangeCode, hasFileScope, type Provider } from "./providers";
import { saveConnection, storedRefresh } from "./tokens";

// The OAuth callback's steps, apart from Next's request and response, so they can be tested (plan PR 36).

export type CloudCallbackDeps = { userId: string | null; db: SupabaseClient; redirectUri: string; fetcher?: typeof fetch };

/** Where to send the person afterwards, with ?cloud=<outcome>&provider=<p> for the page to show. */
export async function cloudCallback(params: URLSearchParams, cookie: string | undefined, deps: CloudCallbackDeps): Promise<string> {
  const st = decodeState(cookie);
  const back = (next: string, outcome: string, p?: Provider) => `${next}${next.includes("?") ? "&" : "?"}cloud=${outcome}${p ? `&provider=${p}` : ""}`;
  if (!st || params.get("state") !== st.state) return back("/account", "error");
  if (!deps.userId) return `/login?next=${encodeURIComponent(st.next)}`;
  if (params.get("error")) return back(st.next, params.get("error") === "access_denied" ? "cancelled" : "error", st.provider);
  const code = params.get("code");
  if (!code) return back(st.next, "error", st.provider);
  try {
    const t = await exchangeCode(st.provider, code, deps.redirectUri, deps.fetcher);
    if (!hasFileScope(st.provider, t.scope)) return back(st.next, "noscope", st.provider);
    const who = await accountInfo(st.provider, t.accessToken, deps.fetcher);
    await saveConnection(deps.db, deps.userId, st.provider, t, who, t.refreshToken ? null : await storedRefresh(deps.db, deps.userId, st.provider));
    return back(st.next, "connected", st.provider);
  } catch (e) {
    return back(st.next, e instanceof CloudError && /database update/.test(e.message) ? "nodb" : "error", st.provider);
  }
}
