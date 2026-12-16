// What the pricing page and the billing page say about each plan, built from the billing catalog (plans, prices and packs in Postgres),
// the Data Studio limits (ds_plan_limits) and the statistical entitlements (lib/datastudio/entitlements.ts). Numbers are never written
// here; only the wording around them is.

import { formatMoney, type Catalog, type PlanView } from "./catalog";
import type { Limits } from "@/lib/datastudio/server";
import { PLAN_KEYS, PLAN_METHOD_TIER, TIER_HIGHLIGHT, TIER_SUMMARY, methodsForTier, planComparison, type PlanKey } from "@/lib/datastudio/entitlements";

export type TeamTerms = { baseSeats: number; seatCredits: number };

/** The plan the pricing and billing pages mark as recommended. */
export const RECOMMENDED_PLAN: PlanKey = "advanced";

/** The Data Studio limits the pricing page shows: one row of ds_plan_limits. */
export type PlanLimits = Pick<Limits, "max_datasets_per_project" | "max_rows" | "max_columns" | "max_upload_bytes" | "max_project_storage_bytes" | "max_account_storage_bytes" | "max_analyses_per_day" | "exports" | "can_combine">;
export type LimitsByPlan = Partial<Record<PlanKey, PlanLimits>>;

export type PlanCard = {
  key: PlanKey; name: string; tagline: string;
  /** "$7.99", or "-" when no USD price is set. */
  price: string; period: string;
  /** "US$79.90 per year", or null when the plan has no annual price. */
  annual: string | null;
  credits: string; renewal: string; projects: string; statistics: string;
  collaboration: string | null; seats: string | null;
  /** Bullet text stored with the plan in the database. */
  bullets: string[];
  /** Checkout is switched on for this plan (plans.active). */
  purchasable: boolean;
  audience: "individual" | "team";
  /** USD amounts for the pricing page's monthly and annual views; null when that price is not set. */
  monthlyUsd: number | null; annualUsd: number | null;
  /** The figures a plan is bought for, shown large on the pricing page: a value ("2,000") and what it counts ("AI credits a month"). */
  figures: { value: string; label: string }[];
  /** The plan this one builds on, for "Everything in Pro, plus". Null for the first plan, whose `adds` is everything it includes. */
  buildsOn: string | null;
  /** Short lines on what this plan adds to the plan it builds on. */
  adds: string[];
};

const usd = (p: PlanView) => p.prices.find((x) => x.currency === "USD") ?? null;
const usdAnnual = (p: PlanView) => (p.annualPrices ?? []).find((x) => x.currency === "USD") ?? null;
const num = (n: number) => n.toLocaleString("en-US");
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "5 MB", "1.5 GB". */
export function sizeText(bytes: number): string {
  const gb = bytes / 1073741824, mb = bytes / 1048576;
  return gb >= 1 ? `${num(Number(gb.toFixed(gb % 1 === 0 ? 0 : 1)))} GB` : `${num(Number(mb.toFixed(mb % 1 === 0 ? 0 : 1)))} MB`;
}

/** Names for AI features (ai_features.feature_key), in comparison order. Which plan has which comes from plans.ai_features. */
const AI_FEATURES: { keys: string[]; label: string; short: string; hint?: string }[] = [
  { keys: ["assistant_light", "assistant_standard"], label: "AI research assistant", short: "AI research assistant" },
  { keys: ["protocol_review"], label: "AI protocol review", short: "protocol review" },
  { keys: ["assistant_deep"], label: "Deep research mode", short: "deep research mode", hint: "For thorough work across several documents" },
  { keys: ["pdf_qa"], label: "Questions about your PDFs", short: "PDF questions" },
  { keys: ["pdf_compare"], label: "Paper comparison", short: "paper comparison", hint: "Side by side, each cell tied to a quoted passage" },
  { keys: ["data_analyst"], label: "AI analyst for Data Studio results", short: "AI analyst for Data Studio results", hint: "Explains computed results and drafts the write-up" },
];
const hasFeature = (p: PlanView | undefined, f: (typeof AI_FEATURES)[number]) => !!p && f.keys.some((k) => p.aiFeatures.includes(k));

/** Tools every account has, whatever the plan. */
const EVERYONE = ["All research calculators", "References, citations and literature search"];
const TEAM_ADDS = ["Shared projects, datasets and reports", "Team workspaces and role-based permissions", "Team administration and seat management", "A shared AI credit pool with per-member limits"];
const EXPORT_NAME: Record<string, string> = { csv: "CSV", svg: "SVG", png: "PNG", python: "Python" };
const exportName = (e: string) => EXPORT_NAME[e] ?? e.toUpperCase();

/** What a plan adds to the one before it (or, for the first plan, what it includes). Only differences that the data shows are listed. */
function planAdds(p: PlanView, prev: PlanView | undefined, limits: LimitsByPlan): string[] {
  const key = p.key as PlanKey, prevKey = prev?.key as PlanKey | undefined;
  const out: string[] = prev ? [] : [...EVERYONE];
  if (p.audience === "team") out.push(...TEAM_ADDS);
  const newAi = AI_FEATURES.filter((f) => hasFeature(p, f) && !hasFeature(prev, f));
  const assistant = newAi.filter((f) => !f.keys.includes("data_analyst")).map((f) => f.short);
  if (assistant.length) out.push(sentence(list(assistant)));
  if (newAi.some((f) => f.keys.includes("data_analyst"))) out.push(AI_FEATURES.find((f) => f.keys.includes("data_analyst"))!.label);
  const tier = PLAN_METHOD_TIER[key];
  if (tier && (!prevKey || PLAN_METHOD_TIER[prevKey] !== tier)) out.push(TIER_HIGHLIGHT[tier].text);
  const l = limits[key], q = prevKey ? limits[prevKey] : undefined;
  if (l && q) {
    const exportsAdded = l.exports.filter((e) => !q.exports.includes(e));
    if (exportsAdded.length) out.push(`${list(exportsAdded.map(exportName))} exports`);
    if (l.can_combine && !q.can_combine) out.push("Merge and append datasets");
    const shared = p.audience === "team";
    const bigger = [
      l.max_upload_bytes > q.max_upload_bytes ? `uploads up to ${sizeText(l.max_upload_bytes)}` : null,
      l.max_account_storage_bytes > q.max_account_storage_bytes ? `${sizeText(l.max_account_storage_bytes)} of ${shared ? "shared " : ""}storage` : null,
    ].filter((x): x is string => !!x);
    if (bigger.length) out.push(sentence(list(bigger)));
  }
  if (p.isPaid && prev && !prev.isPaid) out.push("Top up with extra AI credit packs");
  return out;
}

function planFigures(p: PlanView, team: TeamTerms, limits: LimitsByPlan): { value: string; label: string }[] {
  const key = p.key as PlanKey, isTeam = p.audience === "team";
  const figures = [
    !p.isPaid ? { value: num(p.introCredits), label: "AI credits to start" } : { value: num(p.monthlyCredits), label: isTeam ? "shared AI credits a month" : "AI credits a month" },
    ...(isTeam ? [{ value: num(team.baseSeats), label: "seats included" }] : []),
    { value: p.maxProjects === null ? "Unlimited" : num(p.maxProjects), label: isTeam ? "team projects" : "projects" },
    ...(PLAN_METHOD_TIER[key] ? [{ value: num(methodsForTier(PLAN_METHOD_TIER[key]).length), label: "statistical methods" }] : []),
  ];
  const l = limits[key];
  if (l && !isTeam) figures.push({ value: num(l.max_rows), label: "rows per dataset" });
  return figures;
}

export function planCard(p: PlanView, catalog: Catalog, team: TeamTerms, opts: { prev?: PlanView; limits?: LimitsByPlan } = {}): PlanCard {
  const key = p.key as PlanKey;
  const price = usd(p);
  const seatPrice = key === "team" ? catalog.seatPrices.find((x) => x.currency === "USD") ?? null : null;
  const isTeam = p.audience === "team";
  const limits = opts.limits ?? {};
  return {
    key, name: p.name, tagline: p.tagline, bullets: p.bullets, purchasable: p.active, audience: p.audience,
    price: p.isPaid ? (price ? formatMoney(price.amount, price.currency) : "-") : formatMoney(0, "USD"),
    period: p.isPaid ? (isTeam ? `per month for ${team.baseSeats} seats` : "per month") : "forever",
    annual: p.isPaid && usdAnnual(p) ? `${formatMoney(usdAnnual(p)!.amount, "USD")} per year` : null,
    credits: !p.isPaid
      ? `${num(p.introCredits)} one-time introductory AI credits`
      : isTeam
        ? `${num(p.monthlyCredits)} shared AI credits each month, plus ${num(team.seatCredits)} for each extra paid seat`
        : `${num(p.monthlyCredits)} AI credits each month`,
    renewal: !p.isPaid
      ? "Introductory credits are given once per account and do not reset"
      : isTeam
        ? "Shared credits go to the team pool each paid period; unused ones expire at the end of the period"
        : "Credits reset each month, also on annual billing, and unused ones do not roll over. Plan credits are used before purchased credits",
    projects: p.maxProjects === null ? (isTeam ? "Unlimited team projects (fair use)" : "Unlimited projects") : `Up to ${num(p.maxProjects)} projects`,
    statistics: key in PLAN_METHOD_TIER ? TIER_SUMMARY[PLAN_METHOD_TIER[key]] : "",
    collaboration: isTeam ? "Shared projects, datasets and reports, team workspaces, role-based permissions and team administration" : null,
    seats: isTeam ? (seatPrice ? `Extra seats ${formatMoney(seatPrice.amount, seatPrice.currency)} per seat per month` : "Extra seats per month") : null,
    monthlyUsd: p.isPaid ? price?.amount ?? null : 0,
    annualUsd: p.isPaid ? usdAnnual(p)?.amount ?? null : null,
    figures: planFigures(p, team, limits),
    buildsOn: opts.prev?.name ?? null,
    adds: planAdds(p, opts.prev, limits),
  };
}

/** A plan the public pricing page offers: Free, and paid plans whose checkout is switched on. */
export const offeredOnPricing = (p: { key: string; active?: boolean; purchasable?: boolean }) => p.key === "free" || p.active === true || p.purchasable === true;

/**
 * The plans in upgrade order (Free, Pro, Advanced, Team), skipping any that are missing from the catalog or that `visible` leaves out.
 * Each plan builds on the visible plan before it, so "Everything in X" never names a plan the page does not show.
 */
export function planCards(catalog: Catalog, team: TeamTerms, opts: { limits?: LimitsByPlan; visible?: (p: PlanView) => boolean } = {}): PlanCard[] {
  const plans = PLAN_KEYS.map((k) => catalog.plans.find((p) => p.key === k)).filter((p): p is PlanView => !!p && (!opts.visible || opts.visible(p)));
  return plans.map((p, i) => planCard(p, catalog, team, { prev: plans[i - 1], limits: opts.limits }));
}

/** "2 months free" when the annual price is a whole number of monthly prices, otherwise "Save 17%". Null when annual saves nothing. */
export function annualSaving(monthly: number | null, annual: number | null): string | null {
  if (!monthly || !annual || annual >= monthly * 12) return null;
  const months = 12 - annual / monthly;
  if (Math.abs(months - Math.round(months)) < 0.005 && Math.round(months) >= 1) return `${Math.round(months)} month${Math.round(months) === 1 ? "" : "s"} free`;
  return `Save ${Math.floor((1 - annual / (monthly * 12)) * 100)}%`;
}

export type ComparisonRow = { group: string; label: string; hint?: string; values: (string | boolean)[] };
export type ComparisonTable = { columns: string[]; columnNotes: string[]; rows: ComparisonRow[] };

/** The full plan comparison: price, AI, projects and data, Data Studio statistics and collaboration. Columns follow planCards(). */
export function comparisonTable(catalog: Catalog, team: TeamTerms, opts: { hideUnavailable?: boolean; limits?: LimitsByPlan } = {}): ComparisonTable {
  const cards = planCards(catalog, team, { limits: opts.limits, visible: opts.hideUnavailable ? offeredOnPricing : undefined });
  const pick = (f: (c: PlanCard) => string | boolean) => cards.map(f);
  const view = (c: PlanCard) => catalog.plans.find((p) => p.key === c.key)!;
  const lim = (c: PlanCard) => opts.limits?.[c.key];
  const hasLimits = cards.every((c) => !!lim(c));
  const hasTeam = cards.some((c) => c.audience === "team");
  const seatPrice = catalog.seatPrices.find((x) => x.currency === "USD") ?? null;
  const stats = planComparison();
  const idx = cards.map((c) => PLAN_KEYS.indexOf(c.key));
  // The tier summaries are long sentences; the table counts methods instead and keeps the named-method rows.
  const tierLines = new Set(Object.values(TIER_SUMMARY));
  const dataRow = (label: string, f: (l: PlanLimits, c: PlanCard) => string | boolean, hint?: string): ComparisonRow => ({ group: "Projects and data", label, hint, values: pick((c) => f(lim(c)!, c)) });

  return {
    columns: cards.map((c) => c.name),
    columnNotes: cards.map((c) => (c.key === "free" ? "Free" : c.price === "-" ? "" : `${c.price} a month`)),
    rows: [
      { group: "Price", label: "Monthly price", values: pick((c) => (c.key === "free" ? "Free" : c.audience === "team" ? `${c.price} for ${team.baseSeats} seats` : c.price)) },
      { group: "Price", label: "Annual price", hint: "Paid once a year. AI credits still arrive each month.", values: pick((c) => (c.key === "free" ? false : c.annualUsd !== null ? formatMoney(c.annualUsd, "USD") : false)) },
      ...(hasTeam ? [
        { group: "Price", label: "Seats", values: pick((c) => (c.audience === "team" ? `${num(team.baseSeats)} included` : "1")) },
        { group: "Price", label: "Extra seats", values: pick((c) => (c.audience === "team" ? (seatPrice ? `${formatMoney(seatPrice.amount, seatPrice.currency)} a month each` : true) : false)) },
      ] : []),
      { group: "AI", label: "AI credits", hint: "One credit is US$0.001 of AI processing. Requests are charged for what they use.", values: pick((c) => {
        const p = view(c);
        return !p.isPaid ? `${num(p.introCredits)} one-time` : c.audience === "team" ? `${num(p.monthlyCredits)} a month, shared` : `${num(p.monthlyCredits)} a month`;
      }) },
      ...(hasTeam ? [{ group: "AI", label: "Credits per extra seat", values: pick((c) => (c.audience === "team" ? `${num(team.seatCredits)} a month` : false)) }] : []),
      { group: "AI", label: "Credit renewal", hint: "Unused plan credits do not roll over.", values: pick((c) => (view(c).isPaid ? "Monthly" : "One-time")) },
      { group: "AI", label: "Extra credit packs", hint: "Prepaid top-ups for paid plans.", values: pick((c) => view(c).isPaid) },
      ...AI_FEATURES.filter((f) => cards.some((c) => hasFeature(view(c), f))).map((f) => ({ group: "AI", label: f.label, hint: f.hint, values: pick((c) => hasFeature(view(c), f)) })),
      { group: "Projects and data", label: "Projects", values: pick((c) => { const m = view(c).maxProjects; return m === null ? (c.audience === "team" ? "Unlimited (fair use)" : "Unlimited") : num(m); }) },
      ...(hasLimits ? [
        dataRow("Datasets per project", (l) => num(l.max_datasets_per_project)),
        dataRow("Rows per dataset", (l) => num(l.max_rows)),
        dataRow("Columns per dataset", (l) => num(l.max_columns)),
        dataRow("Upload size", (l) => sizeText(l.max_upload_bytes)),
        dataRow("Storage per project", (l) => sizeText(l.max_project_storage_bytes)),
        dataRow("Total storage", (l, c) => `${sizeText(l.max_account_storage_bytes)}${c.audience === "team" ? ", shared" : ""}`),
        dataRow("Analyses per day", (l) => num(l.max_analyses_per_day), "Statistical analyses never use AI credits."),
        dataRow("Exports", (l) => l.exports.map(exportName).join(", ")),
        dataRow("Merge and append datasets", (l) => l.can_combine),
      ] : []),
      { group: "Data Studio statistics", label: "Statistical methods", values: pick((c) => num(methodsForTier(PLAN_METHOD_TIER[c.key]).length)) },
      ...stats.rows.filter((r) => !tierLines.has(r.label)).map((r) => ({ ...r, values: idx.map((i) => r.values[i]) })),
    ],
  };
}

/** Team terms from billing_settings rows (falls back to the configured defaults when a row cannot be read). */
export function teamTerms(rows: { key: string; value_num: number | string | null }[] | null | undefined): TeamTerms {
  const get = (k: string, d: number) => { const v = rows?.find((r) => r.key === k)?.value_num; return v === null || v === undefined || Number.isNaN(Number(v)) ? d : Number(v); };
  return { baseSeats: get("team_base_paid_seats", 3), seatCredits: get("team_seat_monthly_credits", 2000) };
}

/** ds_plan_limits rows keyed by plan. Rows with a missing or non-numeric limit are left out, so a bad row is never shown. */
export function limitsByPlan(rows: Record<string, unknown>[] | null | undefined): LimitsByPlan {
  const out: LimitsByPlan = {};
  for (const r of rows ?? []) {
    const key = String(r.plan_key) as PlanKey;
    if (!PLAN_KEYS.includes(key)) continue;
    const n = (k: string) => Number(r[k]);
    const nums = ["max_datasets_per_project", "max_rows", "max_columns", "max_upload_bytes", "max_project_storage_bytes", "max_account_storage_bytes", "max_analyses_per_day"];
    if (nums.some((k) => r[k] === null || r[k] === undefined || !Number.isFinite(n(k)))) continue;
    out[key] = {
      max_datasets_per_project: n("max_datasets_per_project"), max_rows: n("max_rows"), max_columns: n("max_columns"), max_upload_bytes: n("max_upload_bytes"),
      max_project_storage_bytes: n("max_project_storage_bytes"), max_account_storage_bytes: n("max_account_storage_bytes"), max_analyses_per_day: n("max_analyses_per_day"),
      exports: Array.isArray(r.exports) ? (r.exports as unknown[]).map(String) : ["csv"], can_combine: r.can_combine === true,
    };
  }
  return out;
}
