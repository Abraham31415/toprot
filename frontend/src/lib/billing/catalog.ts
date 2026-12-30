import type { SupabaseClient } from "@supabase/supabase-js";
import { planTitle } from "./plan-name";

// Plans, prices and credit packs are rows in Postgres (tables plans, billing_prices, credit_packs), edited with SQL.
// Nothing about them is hard-coded in the application: the pricing page, the billing page and checkout all read this.

export type Price = { currency: string; amount: number };
export type PlanView = {
  key: string; name: string; tagline: string; isPaid: boolean; monthlyCredits: number; introCredits: number;
  maxProjects: number | null; aiFeatures: string[]; bullets: string[]; prices: Price[];
  /** Prices for a year paid up front (billing_prices kind plan_annual). Credits are still granted monthly. */
  annualPrices: Price[];
  /** False while the plan is switched off for checkout (plans.active). Only listed with includeInactive. */
  active: boolean;
  /** "individual" (a personal subscription) or "team" (bought by a team owner for the team). */
  audience: "individual" | "team";
  sort: number;
};
export type PackView = { key: string; name: string; credits: number; expiryDays: number; prices: Price[] };
export type Catalog = { plans: PlanView[]; packs: PackView[]; currencies: string[]; /** Price of one extra Team seat per month. */ seatPrices: Price[] };

type Row = Record<string, unknown>;
const prices = (rows: Row[], kind: string, key: string): Price[] =>
  rows.filter((p) => p.kind === kind && p.product_key === key).map((p) => ({ currency: String(p.currency), amount: Number(p.amount) })).sort((a, b) => (a.currency === "USD" ? -1 : b.currency === "USD" ? 1 : a.currency.localeCompare(b.currency)));

/**
 * includeInactive lists plans that are switched off for checkout too, so the pricing and billing pages can show every plan; checkout itself
 * (billing_create_payment) still refuses an inactive plan.
 *
 * A failed read is tried once more after a short pause, since a brief connection problem is the usual cause. "JWT issued at future"
 * (PGRST303) means the database's clock is a moment behind the clock that signed the key; it clears within seconds, so that one is tried
 * up to three more times, waiting longer each time. If the reads still fail this throws: a failed read must not pass for an empty table,
 * which once showed every paid plan with no price.
 */
const CLOCK_SKEW_DELAYS_MS = [500, 1500, 3000];
const isClockSkew = (e: { code?: string; message?: string } | null | undefined) => e?.code === "PGRST303" || /issued at future/i.test(e?.message ?? "");

export async function loadCatalog(db: SupabaseClient, opts: { includeInactive?: boolean; retryDelaysMs?: number[] } = {}): Promise<Catalog> {
  const read = async () => {
    const planQuery = db.from("plans").select("*").order("sort");
    const [plansRes, packsRes, pricesRes] = await Promise.all([
      opts.includeInactive ? planQuery : planQuery.eq("active", true),
      db.from("credit_packs").select("*").eq("active", true).order("sort"),
      db.from("billing_prices").select("kind, product_key, currency, amount").eq("active", true),
    ]);
    const failed = ([["plans", plansRes], ["credit_packs", packsRes], ["billing_prices", pricesRes]] as const).find(([, res]) => res.error);
    return { plansRes, packsRes, pricesRes, failed };
  };
  const delays = opts.retryDelaysMs ?? CLOCK_SKEW_DELAYS_MS;
  let r = await read();
  let tries = 1;
  while (r.failed && (tries === 1 || (isClockSkew(r.failed[1].error) && tries <= delays.length))) {
    await new Promise((resolve) => setTimeout(resolve, delays[Math.min(tries - 1, delays.length - 1)]));
    r = await read();
    tries += 1;
  }
  if (r.failed) {
    const [table, res] = r.failed;
    throw new Error(`Billing catalog: reading ${table} failed ${tries === 2 ? "twice" : `${tries} times`} (${res.error?.code ?? res.status}): ${res.error?.message}`, { cause: res.error });
  }
  const { plansRes, packsRes, pricesRes } = r;
  const plans = plansRes.data, packs = packsRes.data;
  const priceRows = (pricesRes.data ?? []) as Row[];
  return {
    plans: ((plans ?? []) as Row[]).map((p) => ({
      key: String(p.plan_key), name: planTitle(String(p.name)), tagline: String(p.tagline ?? ""), isPaid: p.is_paid === true,
      monthlyCredits: Number(p.monthly_credits), introCredits: Number(p.intro_credits), maxProjects: p.max_projects === null ? null : Number(p.max_projects),
      aiFeatures: (p.ai_features as string[]) ?? [], bullets: (p.bullets as string[]) ?? [], prices: prices(priceRows, "plan", String(p.plan_key)), annualPrices: prices(priceRows, "plan_annual", String(p.plan_key)),
      active: p.active !== false, audience: p.audience === "team" ? "team" : "individual", sort: Number(p.sort ?? 0),
    })),
    packs: ((packs ?? []) as Row[]).map((p) => ({ key: String(p.pack_key), name: String(p.name), credits: Number(p.credits), expiryDays: Number(p.expiry_days), prices: prices(priceRows, "pack", String(p.pack_key)) })),
    seatPrices: prices(priceRows, "plan", "team_seat"),
    currencies: [...new Set(priceRows.map((p) => String(p.currency)))].sort((a, b) => (a === "USD" ? -1 : b === "USD" ? 1 : a.localeCompare(b))),
  };
}

export function formatMoney(amount: number, currency: string): string {
  try {
    const zeroDecimal = ["UGX", "RWF", "KES"].includes(currency) && Number.isInteger(amount);
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: zeroDecimal ? 0 : 2, maximumFractionDigits: zeroDecimal ? 0 : 2 }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}
