import { createAdminClient } from "@/lib/supabase/admin";
import { loadCatalog, type Catalog } from "@/lib/billing/catalog";
import { offeredOnPricing, teamTerms, type LimitsByPlan, type MoreLimits, type TeamTerms } from "@/lib/billing/plan-display";
import { loadPlanLimits } from "@/lib/billing/plan-limits-load";

// Plans, prices and limits for the public pages that show them (the pricing page and the homepage), read from the database.

export type PricingData = { catalog: Catalog; team: TeamTerms; limits: LimitsByPlan; more: MoreLimits };

export async function loadPricing(): Promise<PricingData | null> {
  try {
    const db = createAdminClient();
    const [catalog, settings, { limits, more }] = await Promise.all([
      loadCatalog(db, { includeInactive: true }),
      db.from("billing_settings").select("key, value_num").in("key", ["team_base_paid_seats", "team_seat_monthly_credits"]),
      loadPlanLimits(db),
    ]);
    // A paid plan on offer with no price would show "Price not set": treat that as a failed load, not as something to publish.
    const unpriced = catalog.plans.filter((p) => p.isPaid && offeredOnPricing(p) && !p.prices.some((x) => x.currency === "USD")).map((p) => p.key);
    if (unpriced.length) throw new Error(`no active USD price in billing_prices for: ${unpriced.join(", ")}`);
    // Without a limits table the page still shows plans and prices; it only leaves out the rows and figures that need it.
    return { catalog, team: teamTerms(settings.data as { key: string; value_num: number }[] | null), limits, more };
  } catch (e) {
    console.error("Public pages: could not load plans and prices", e);
    // At build time there is no earlier page to keep, so the page says pricing is temporarily unavailable. After that, throwing makes Next.js
    // keep serving the last good page and try again on the next request, instead of caching a page without prices for 5 minutes.
    if (process.env.NEXT_PHASE === "phase-production-build") return null;
    throw e;
  }
}

