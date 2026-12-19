import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Who may use the admin inbox connector, and as which administrator.
//
// Claude's custom connectors take a server address and, optionally, OAuth. They cannot send a fixed Authorization header, so the
// secret is part of the address: https://www.toprot.org/api/mcp/<MCP_CONNECTOR_SECRET>. Other MCP clients may instead call
// /api/mcp with `Authorization: Bearer <MCP_CONNECTOR_SECRET>`. Either way the connector is off until both variables below are set,
// and a wrong or missing secret gets the same plain 404 as a page that does not exist.
//
// The connector acts as one administrator, MCP_CONNECTOR_ADMIN_EMAIL, who must be in app_admins. The database functions check that
// administrator again on every call, apply the same hourly sending limit and Resend quota as the console, and write the audit log.

export const MIN_SECRET_LENGTH = 32;

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** The connector's secret when it is set and long enough, otherwise null (the connector is off). */
export function connectorSecret(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.MCP_CONNECTOR_SECRET?.trim() ?? "";
  return s.length >= MIN_SECRET_LENGTH ? s : null;
}

/** Compares in constant time. Both sides are hashed first so their lengths do not leak either. */
export function secretMatches(given: string | null | undefined, secret: string | null): boolean {
  if (!secret || typeof given !== "string" || given.length === 0 || given.length > 512) return false;
  return timingSafeEqual(digest(given), digest(secret));
}

/** The secret from `Authorization: Bearer <secret>`, if any. */
export function bearer(req: Request): string | null {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(\S+)\s*$/i);
  return m ? m[1] : null;
}

export type ConnectorActor = { userId: string; email: string; role: string };

let cache: { email: string; actor: ConnectorActor; at: number } | null = null;
const CACHE_MS = 5 * 60_000;

/** Forgets the cached administrator. For tests. */
export function resetActorCache() { cache = null; }

/**
 * The administrator the connector acts as: the app_admins row whose account email is MCP_CONNECTOR_ADMIN_EMAIL. Null when the
 * variable is unset or no administrator has that email. Looked up again every five minutes, so removing the administrator takes
 * effect without a redeploy (and the database refuses them at once anyway).
 */
export async function connectorActor(db: SupabaseClient, env: Record<string, string | undefined> = process.env, now = Date.now()): Promise<ConnectorActor | null> {
  const email = env.MCP_CONNECTOR_ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  if (!email.includes("@")) return null;
  if (cache && cache.email === email && now - cache.at < CACHE_MS) return cache.actor;
  const { data, error } = await db.from("app_admins").select("user_id, role");
  if (error || !data) return null;
  for (const row of data as { user_id: string; role: string }[]) {
    const { data: u } = await db.auth.admin.getUserById(row.user_id);
    if (u?.user?.email?.toLowerCase() === email) {
      const actor = { userId: row.user_id, email, role: row.role };
      cache = { email, actor, at: now };
      return actor;
    }
  }
  return null;
}
