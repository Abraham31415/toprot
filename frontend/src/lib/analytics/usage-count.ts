import { createAdminClient } from "@/lib/supabase/admin";
import type { Area } from "./areas";
import { limitKeyFor } from "./limits";

// Daily totals for the admin Engagement page: one more for a workspace area opened, or for a plan limit someone ran into. Nothing that
// identifies a person or a project is sent, only the kind and the key. Counting never slows down or breaks what the person was doing.

async function bump(kind: "area" | "limit", key: string): Promise<void> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    await createAdminClient().rpc("usage_count_bump", { p_kind: kind, p_key: key });
  } catch { /* counting must never get in the way */ }
}

export const countArea = (area: Area): Promise<void> => bump("area", area);

/** Counts the plan limit behind a refusal message, if it is one. Any other message is ignored. */
export async function noteLimitHit(message: unknown): Promise<void> {
  const key = limitKeyFor(message);
  if (key) await bump("limit", key);
}
