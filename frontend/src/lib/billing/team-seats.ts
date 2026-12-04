import type { SupabaseClient } from "@supabase/supabase-js";
import { addonQuantity, DodoError, getSubscription, setSubscriptionAddons, type DodoConfig } from "./dodo";

// Keeps the extra-seat add-on on a team's Dodo subscription equal to the seats the team should be billed for from the next renewal
// (paid seats, or the lower count chosen for the next period, minus the base seats). Nothing is charged here: the change uses
// do_not_bill, so the new quantity takes effect at the next renewal. The database decides the target (team_seat_sync_due) and
// clears provider_seat_sync_pending only when Dodo carries exactly that target (team_seat_sync_done).

type Fetch = typeof fetch;
export type SeatSyncRow = { team_id: string; provider_subscription_id: string; extra_seats: number };
export type SeatSyncResult = "synced" | "already_in_step" | "not_configured";

async function mapped(db: SupabaseClient, kind: "plan" | "addon", key: string): Promise<string | null> {
  const { data } = await db.from("billing_provider_products").select("product_id").eq("provider", "dodo").eq("kind", kind).eq("product_key", key).maybeSingle();
  return (data?.product_id as string | undefined) ?? null;
}

export async function syncTeamSeats(db: SupabaseClient, cfg: DodoConfig, row: SeatSyncRow, f: Fetch = fetch): Promise<SeatSyncResult> {
  const [teamProduct, seatAddon] = await Promise.all([mapped(db, "plan", "team"), mapped(db, "addon", "team_seat")]);
  if (!teamProduct || !seatAddon) return "not_configured";
  const sub = await getSubscription(cfg, row.provider_subscription_id, f);
  // Only ever touch a subscription to our Teams product.
  if (sub.productId !== teamProduct) throw new DodoError("The subscription is not a Teams subscription.", false);
  const want = Math.max(0, Math.floor(row.extra_seats));
  let result: SeatSyncResult = "already_in_step";
  if (addonQuantity(sub, seatAddon) !== want) {
    // Dodo replaces the whole add-on list, so keep any other add-on as it is.
    const others = sub.addons.filter((a) => a.addonId !== seatAddon);
    await setSubscriptionAddons(cfg, row.provider_subscription_id, { productId: teamProduct, addons: [...others, { addonId: seatAddon, quantity: want }] }, f);
    result = "synced";
  }
  const done = await db.rpc("team_seat_sync_done", { p_team: row.team_id, p_provider_subscription_id: row.provider_subscription_id, p_extra: want });
  if (done.error) throw new DodoError("Could not record the seat change.", true);
  return result;
}

/** Syncs every team waiting for it (or one team). Failures are left flagged for the next run, never thrown. */
export async function syncDueTeamSeats(db: SupabaseClient, cfg: DodoConfig, opts: { teamId?: string } = {}, f: Fetch = fetch): Promise<{ synced: number; failed: number }> {
  const out = { synced: 0, failed: 0 };
  const { data, error } = await db.rpc("team_seat_sync_due", { p_team: opts.teamId ?? null, p_limit: 50 });
  if (error) return { synced: 0, failed: 1 };
  for (const row of (data ?? []) as SeatSyncRow[]) {
    try {
      const r = await syncTeamSeats(db, cfg, row, f);
      if (r === "not_configured") out.failed++; else out.synced++;
    } catch {
      out.failed++;
    }
  }
  return out;
}
