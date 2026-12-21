import type { SupabaseClient } from "@supabase/supabase-js";
import { openSecret, sealSecret } from "@/lib/crypto/secrets";
import { CloudError, PROVIDER_NAME, refreshAccess, revoke, type Provider, type TokenSet } from "./providers";

// Storing and using cloud tokens (plan PR 36). Service role only: the caller has already checked who is signed in.

export type CloudConnectionRow = {
  user_id: string; provider: Provider; account_email: string | null; account_name: string | null; scope: string;
  refresh_token_sealed: string; access_token_sealed: string | null; access_expires_at: string | null; status: "ok" | "reconnect"; connected_at: string;
};
export type CloudStatus = { provider: Provider; email: string | null; name: string | null; status: "ok" | "reconnect"; connectedAt: string };

export async function saveConnection(db: SupabaseClient, userId: string, p: Provider, t: TokenSet, who: { email: string | null; name: string | null }, existingRefresh?: string | null): Promise<void> {
  const refresh = t.refreshToken ?? existingRefresh;
  if (!refresh) throw new CloudError(`${PROVIDER_NAME[p]} did not grant lasting access. Try connecting again.`);
  const now = new Date().toISOString();
  const { error } = await db.from("cloud_connections").upsert({
    user_id: userId, provider: p, account_email: who.email, account_name: who.name, scope: t.scope,
    refresh_token_sealed: sealSecret(refresh), access_token_sealed: sealSecret(t.accessToken), access_expires_at: t.expiresAt.toISOString(),
    status: "ok", connected_at: now, updated_at: now,
  }, { onConflict: "user_id,provider" });
  if (error) throw new CloudError("The connection could not be saved. If this keeps happening, the database update for cloud connections may not be in place yet.");
}

/** The refresh token kept for this person and provider, if any (Google sends one only on first consent unless asked again). */
export async function storedRefresh(db: SupabaseClient, userId: string, p: Provider): Promise<string | null> {
  const { data } = await db.from("cloud_connections").select("refresh_token_sealed").eq("user_id", userId).eq("provider", p).maybeSingle();
  return data ? openSecret((data as { refresh_token_sealed: string }).refresh_token_sealed) : null;
}

export async function cloudStatuses(db: SupabaseClient, userId: string): Promise<CloudStatus[]> {
  const { data, error } = await db.from("cloud_connections").select("provider, account_email, account_name, status, connected_at").eq("user_id", userId);
  if (error) return [];
  return ((data ?? []) as Pick<CloudConnectionRow, "provider" | "account_email" | "account_name" | "status" | "connected_at">[])
    .map((r) => ({ provider: r.provider, email: r.account_email, name: r.account_name, status: r.status, connectedAt: r.connected_at }));
}

/**
 * A working access token, refreshed when it ends within a minute. A refresh token that no longer works marks the connection for
 * reconnecting, and the error says so. Microsoft may send a new refresh token each time; it replaces the old one.
 */
export async function accessToken(db: SupabaseClient, userId: string, p: Provider, f: typeof fetch = fetch): Promise<string> {
  const { data } = await db.from("cloud_connections").select("*").eq("user_id", userId).eq("provider", p).maybeSingle();
  const row = data as CloudConnectionRow | null;
  if (!row) throw new CloudError(`Connect ${PROVIDER_NAME[p]} on your Account page first.`, true);
  if (row.status === "reconnect") throw new CloudError(`${PROVIDER_NAME[p]} access has ended. Connect again on your Account page.`, true);
  const current = row.access_token_sealed ? openSecret(row.access_token_sealed) : null;
  if (current && row.access_expires_at && new Date(row.access_expires_at).getTime() - Date.now() > 60_000) return current;
  const refresh = openSecret(row.refresh_token_sealed);
  if (!refresh) throw new CloudError(`The stored ${PROVIDER_NAME[p]} access can no longer be read. Connect again on your Account page.`, true);
  try {
    const t = await refreshAccess(p, refresh, f);
    await db.from("cloud_connections").update({
      access_token_sealed: sealSecret(t.accessToken), access_expires_at: t.expiresAt.toISOString(), updated_at: new Date().toISOString(),
      ...(t.refreshToken ? { refresh_token_sealed: sealSecret(t.refreshToken) } : {}),
    }).eq("user_id", userId).eq("provider", p);
    return t.accessToken;
  } catch (e) {
    if (e instanceof CloudError && e.reconnect) await db.from("cloud_connections").update({ status: "reconnect", access_token_sealed: null, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("provider", p);
    throw e;
  }
}

/** Forgets the connection, after telling Google that access is no longer needed. */
export async function removeConnection(db: SupabaseClient, userId: string, p: Provider, f: typeof fetch = fetch): Promise<void> {
  const { data } = await db.from("cloud_connections").select("refresh_token_sealed").eq("user_id", userId).eq("provider", p).maybeSingle();
  const refresh = data ? openSecret((data as { refresh_token_sealed: string }).refresh_token_sealed) : null;
  if (refresh) await revoke(p, refresh, f);
  const { error } = await db.from("cloud_connections").delete().eq("user_id", userId).eq("provider", p);
  if (error) throw new CloudError("The connection could not be removed. Try again.");
}
