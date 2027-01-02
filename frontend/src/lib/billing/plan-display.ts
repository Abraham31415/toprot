// What the pricing page and the billing page say about each plan, built from the billing catalog (plans, prices and packs in Postgres),
// the Data Studio limits (ds_plan_limits) and the statistical entitlements (lib/datastudio/entitlements.ts). Numbers are never written
// here; only the wording around them is.

import { formatMoney, type Catalog, type PlanView } from "./catalog";
import type { Limits } from "@/lib/datastudio/server";
import { PLAN_KEYS, PLAN_METHOD_TIER, TIER_HIGHLIGHT, TIER_SUMMARY, methodsForTier, planComparison, type PlanKey } from "@/lib/datastudio/entitlements";
import { MAX_CELLS } from "@/lib/datastudio/types";

export type TeamTerms = { baseSeats: number; seatCredits: number };

/** The plan the pricing and billing pages mark as recommended. */
export const RECOMMENDED_PLAN: PlanKey = "advanced";

/** The Data Studio limits the pricing page shows: one row of ds_plan_limits. */
export type PlanLimits = Pick<Limits, "max_datasets_per_project" | "max_rows" | "max_columns" | "max_upload_bytes" | "max_project_storage_bytes" | "max_account_storage_bytes" | "max_analyses_per_day" | "exports" | "can_combine">
  & { max_versions_per_dataset?: number };
export type LimitsByPlan = Partial<Record<PlanKey, PlanLimits>>;

/**
 * The other limits a plan sets, each from its own table: the PDF library (pdf_plan_limits), data collection (dc_plan_limits), people per
 * project (collab_role_limits) and a team's caps (team_limits, state "team"). Any part that could not be read is left out, and the rows
 * that need it are left out with it.
 */
export type MoreLimits = {
  library?: Partial<Record<PlanKey, { max_documents: number; max_storage_bytes: number; max_file_bytes: number }>>;
  collection?: Partial<Record<PlanKey, { max_open_forms: number | null; max_responses_per_month: number; team_tools: boolean; live_datasets: boolean }>>;
  people?: Partial<Record<PlanKey, { reviewer: number; editor: number; viewer: number }>>;
  team?: { max_projects?: number; max_guests?: number; max_storage_mb?: number };
};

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
const WRITING_AI = ["writing_rewrite", "writing_review", "writing_support", "writing_consistency", "writing_draft", "writing_complete", "writing_ideas", "writing_reporting", "writing_journal_fit"];
const DEEP = ["assistant_deep", "protocol_review_deep", "writing_review_deep", "writing_draft_deep", "writing_reporting_deep", "writing_consistency_deep", "pdf_qa_deep", "pdf_compare_deep", "data_analyst_deep", "writing_journal_fit_deep"];
const AI_FEATURES: { keys: string[]; label: string; short: string; hint?: string; /** What the Free plan has of a feature that only paid plans include. */ free?: { table: string; card: string } }[] = [
  { keys: ["assistant_light", "assistant_standard"], label: "AI research assistant", short: "AI research assistant" },
  { keys: ["assistant_literature"], label: "Ask the literature", short: "Ask the literature", hint: "Searches PubMed, Europe PMC and OpenAlex and answers from the abstracts, each statement with a quote checked word for word", free: { table: "1 question", card: "One question to the literature, answered with quotes" } },
  { keys: ["toolkit_pick", "toolkit_explain"], label: "AI on the Research Toolkit", short: "AI help with the research calculators", hint: "Picks the calculator for your study question, explains a result and writes the sample size paragraph; the calculator computes every number. 10 a day on Free" },
  { keys: ["protocol_review"], label: "AI protocol review", short: "protocol review" },
  { keys: ["protocol_suggest"], label: "Protocol field suggestions", short: "protocol field suggestions", hint: "Suggested wording for objectives, criteria, variables, methods and ethics" },
  { keys: WRITING_AI, label: "Writing AI", short: "Writing AI", hint: "Rewrites, reviews, drafts, supporting sources, methods and reporting checks, journal fit reviews, section ideas and next sentence" },
  { keys: ["pdf_qa"], label: "Questions about your PDFs", short: "PDF questions" },
  { keys: ["pdf_compare"], label: "Paper comparison", short: "paper comparison", hint: "Side by side, each cell tied to a quoted passage" },
  { keys: ["evidence_fill", "evidence_fill_abstracts"], label: "Evidence table fill", short: "evidence table fill", hint: "Your own columns, and values proposed for every row from the abstracts or PDFs, each with a quote checked word for word" },
  { keys: ["sample_size_figures"], label: "Published figures for sample size", short: "published figures for sample size", hint: "Prevalences, standard deviations and odds ratios from your papers or a database search, each with a quote checked word for word" },
  { keys: ["extraction_fill"], label: "Data extraction fill", short: "data extraction fill", hint: "Proposes a study's values for your extraction form from its PDF, each with a quote checked word for word" },
  { keys: ["screening_suggest"], label: "Screening suggestions", short: "screening suggestions", hint: "Include, exclude or unsure at title and abstract, checked against your criteria; you decide" },
  { keys: ["screening_fulltext_suggest"], label: "Full-text screening suggestions", short: "full-text screening suggestions", hint: "Include, exclude or unsure from the study's PDF, with the exclusion reason and a quote checked word for word; you decide" },
  { keys: ["rob_suggest"], label: "Risk of bias suggestions", short: "risk of bias suggestions", hint: "An answer for each domain from the study's PDF on the strongest model, each with a quote checked word for word; you judge" },
  { keys: DEEP, label: "Deep mode", short: "Deep mode", hint: "A stronger model that reads and checks more, for the assistant, protocol review, writing, PDFs and the Data Studio analyst" },
  { keys: ["data_prepare"], label: "Prepare data with AI", short: "data preparation in Data Studio", hint: "Describe the column or the checks you need; ToProt calculates them and you approve each one" },
  { keys: ["data_analyse"], label: "Analyse data with AI", short: "analysis planning in Data Studio", hint: "One proposed analysis per objective, with its variables and a reason; you tick and run, and ToProt computes every number" },
  { keys: ["data_analyst"], label: "AI analyst for Data Studio results", short: "AI analyst for Data Studio results", hint: "Explains computed results and drafts the write-up" },
];
const hasFeature = (p: PlanView | undefined, f: (typeof AI_FEATURES)[number]) => !!p && f.keys.some((k) => p.aiFeatures.includes(k));

/** Tools every account has, whatever the plan. */
const EVERYONE = ["All research calculators", "References, citations and literature search"];
const TEAM_ADDS = ["Shared projects, datasets and reports", "Team workspaces and role-based permissions", "Team administration and seat management", "A shared AI credit pool with per-member limits"];
const EXPORT_NAME: Record<string, string> = { csv: "CSV", svg: "SVG", png: "PNG", python: "Python", xlsx: "Excel", dta: "Stata", sav: "SPSS", redcap: "REDCap", r: "R", do: "Stata do-file" };
const exportName = (e: string) => EXPORT_NAME[e] ?? e.toUpperCase();

/** What a plan adds to the one before it (or, for the first plan, what it includes). Only differences that the data shows are listed. */
function planAdds(p: PlanView, prev: PlanView | undefined, limits: LimitsByPlan, more: MoreLimits, all: PlanView[]): string[] {
  const key = p.key as PlanKey, prevKey = prev?.key as PlanKey | undefined;
  const out: string[] = prev ? [] : [...EVERYONE];
  if (p.audience === "team") out.push(...TEAM_ADDS);
  const newAi = AI_FEATURES.filter((f) => hasFeature(p, f) && !hasFeature(prev, f));
  const assistant = newAi.filter((f) => !f.keys.includes("data_analyst")).map((f) => f.short);
  if (assistant.length) out.push(sentence(list(assistant)));
  if (!p.isPaid) out.push(...AI_FEATURES.flatMap((f) => (f.free && !hasFeature(p, f) && all.some((x) => hasFeature(x, f)) ? [f.free.card] : [])));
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
      // A team's total is shared by the whole team, so it is worth saying even when it is the same size as the plan before.
      l.max_account_storage_bytes > q.max_account_storage_bytes || (shared && l.max_account_storage_bytes >= q.max_account_storage_bytes)
        ? `${sizeText(l.max_account_storage_bytes)} of ${shared ? "shared " : ""}storage` : null,
    ].filter((x): x is string => !!x);
    if (bigger.length) out.push(sentence(list(bigger)));
  }
  const lib = more.library?.[key], libPrev = prevKey ? more.library?.[prevKey] : undefined;
  if (lib && (!prev || (libPrev && lib.max_documents > libPrev.max_documents))) out.push(`${p.audience === "team" ? "A shared PDF library" : "A PDF library"} of ${num(lib.max_documents)} papers`);
  const dc = more.collection?.[key], dcPrev = prevKey ? more.collection?.[prevKey] : undefined;
  if (dc && (!prev || (dcPrev && dc.max_responses_per_month > dcPrev.max_responses_per_month))) {
    out.push(`${dc.max_open_forms === null ? "Unlimited open forms" : `${num(dc.max_open_forms)} open form${dc.max_open_forms === 1 ? "" : "s"}`} and ${num(dc.max_responses_per_month)} responses a month`);
  }
  if (dc?.team_tools && !(dcPrev?.team_tools)) out.push("Data collectors and double entry");
  if (p.isPaid && prev && !prev.isPaid) out.push("Top up with extra AI credit packs");
  return out;
}

function planFigures(p: PlanView, team: TeamTerms, limits: LimitsByPlan, more: MoreLimits): { value: string; label: string }[] {
  const key = p.key as PlanKey, isTeam = p.audience === "team";
  const teamCap = isTeam ? more.team?.max_projects : undefined;
  const figures = [
    !p.isPaid ? { value: num(p.introCredits), label: "AI credits to start" } : { value: num(p.monthlyCredits), label: isTeam ? "shared AI credits a month" : "AI credits a month" },
    ...(isTeam ? [{ value: num(team.baseSeats), label: "seats included" }] : []),
    { value: p.maxProjects === null ? (teamCap ? num(teamCap) : "Unlimited") : num(p.maxProjects), label: isTeam ? "team projects" : "projects" },
    ...(PLAN_METHOD_TIER[key] ? [{ value: num(methodsForTier(PLAN_METHOD_TIER[key]).length), label: "statistical methods" }] : []),
  ];
  const l = limits[key];
  if (l && !isTeam) figures.push({ value: num(l.max_rows), label: "rows per dataset" });
  return figures;
}

/** Every plan's rows and columns sit inside Data Studio's one cell limit, so the figures never promise a shape it cannot open. */
const CELLS_HINT = `Up to ${(MAX_CELLS / 1e6).toLocaleString("en-GB")} million cells (rows × columns) in one dataset, for example 100,000 rows × 30 columns.`;

export function planCard(p: PlanView, catalog: Catalog, team: TeamTerms, opts: { prev?: PlanView; limits?: LimitsByPlan; more?: MoreLimits } = {}): PlanCard {
  const key = p.key as PlanKey;
  const price = usd(p);
  const seatPrice = key === "team" ? catalog.seatPrices.find((x) => x.currency === "USD") ?? null : null;
  const isTeam = p.audience === "team";
  const limits = opts.limits ?? {}, more = opts.more ?? {};
  const teamCap = isTeam ? more.team?.max_projects : undefined;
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
    projects: p.maxProjects === null ? (teamCap ? `Up to ${num(teamCap)} team projects` : isTeam ? "Unlimited team projects (fair use)" : "Unlimited projects") : `Up to ${num(p.maxProjects)} projects`,
    statistics: key in PLAN_METHOD_TIER ? TIER_SUMMARY[PLAN_METHOD_TIER[key]] : "",
    collaboration: isTeam ? "Shared projects, datasets and reports, team workspaces, role-based permissions and team administration" : null,
    seats: isTeam ? (seatPrice ? `Extra seats ${formatMoney(seatPrice.amount, seatPrice.currency)} per seat per month` : "Extra seats per month") : null,
    monthlyUsd: p.isPaid ? price?.amount ?? null : 0,
    annualUsd: p.isPaid ? usdAnnual(p)?.amount ?? null : null,
    figures: planFigures(p, team, limits, more),
    buildsOn: opts.prev?.name ?? null,
    adds: planAdds(p, opts.prev, limits, more, catalog.plans),
  };
}

/** A plan the public pricing page offers: Free, and paid plans whose checkout is switched on. */
export const offeredOnPricing = (p: { key: string; active?: boolean; purchasable?: boolean }) => p.key === "free" || p.active === true || p.purchasable === true;

/**
 * The plans in upgrade order (Free, Pro, Advanced, Team), skipping any that are missing from the catalog or that `visible` leaves out.
 * Each plan builds on the visible plan before it, so "Everything in X" never names a plan the page does not show.
 */
export function planCards(catalog: Catalog, team: TeamTerms, opts: { limits?: LimitsByPlan; more?: MoreLimits; visible?: (p: PlanView) => boolean } = {}): PlanCard[] {
  const plans = PLAN_KEYS.map((k) => catalog.plans.find((p) => p.key === k)).filter((p): p is PlanView => !!p && (!opts.visible || opts.visible(p)));
  return plans.map((p, i) => planCard(p, catalog, team, { prev: plans[i - 1], limits: opts.limits, more: opts.more }));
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
export function comparisonTable(catalog: Catalog, team: TeamTerms, opts: { hideUnavailable?: boolean; limits?: LimitsByPlan; more?: MoreLimits } = {}): ComparisonTable {
  const more = opts.more ?? {};
  const cards = planCards(catalog, team, { limits: opts.limits, more, visible: opts.hideUnavailable ? offeredOnPricing : undefined });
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
  // A group of rows from one of the other limit tables, only when every column has its row.
  function moreRows<T>(group: string, part: Partial<Record<PlanKey, T>> | undefined, rows: [string, (l: T, c: PlanCard) => string | boolean, string?][]): ComparisonRow[] {
    if (!part || !cards.every((c) => !!part[c.key])) return [];
    return rows.map(([label, f, hint]) => ({ group, label, hint, values: pick((c) => f(part[c.key]!, c)) }));
  }
  const shared = (c: PlanCard, v: string) => (c.audience === "team" ? `${v}, shared` : v);
  const teamCap = more.team?.max_projects;
  const people = (n: number) => (n > 0 ? num(n) : false);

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
      ...AI_FEATURES.filter((f) => cards.some((c) => hasFeature(view(c), f))).map((f) => ({ group: "AI", label: f.label, hint: f.hint, values: pick((c) => hasFeature(view(c), f) || (!view(c).isPaid && f.free?.table) || false) })),
      { group: "Projects and data", label: "Projects", values: pick((c) => { const m = view(c).maxProjects; return m === null ? (c.audience === "team" ? (teamCap ? num(teamCap) : "Unlimited (fair use)") : "Unlimited") : num(m); }) },
      ...(hasLimits ? [
        dataRow("Datasets per project", (l) => num(l.max_datasets_per_project)),
        dataRow("Rows per dataset", (l) => num(l.max_rows), CELLS_HINT),
        dataRow("Columns per dataset", (l) => num(l.max_columns), CELLS_HINT),
        dataRow("Upload size", (l) => sizeText(l.max_upload_bytes)),
        dataRow("Storage per project", (l) => sizeText(l.max_project_storage_bytes), "For one project's datasets."),
        dataRow("Storage", (l, c) => shared(c, sizeText(l.max_account_storage_bytes)), "One total for datasets, project documents and collected responses."),
        dataRow("Analyses per day", (l) => num(l.max_analyses_per_day), "Statistical analyses never use AI credits."),
        dataRow("Exports", (l) => l.exports.map(exportName).join(", ")),
        dataRow("Merge and append datasets", (l) => l.can_combine),
        ...(cards.every((c) => typeof lim(c)?.max_versions_per_dataset === "number") ? [dataRow("Versions per dataset", (l) => num(l.max_versions_per_dataset!), "Each cleaning step you save is a version.")] : []),
      ] : []),
      ...moreRows("PDF library", more.library, [
        ["PDFs", (l, c) => shared(c, num(l.max_documents))],
        ["Library storage", (l, c) => shared(c, sizeText(l.max_storage_bytes))],
        ["Largest PDF", (l) => sizeText(l.max_file_bytes)],
      ]),
      ...moreRows("Data collection", more.collection, [
        ["Open forms at once", (l) => (l.max_open_forms === null ? "Unlimited" : num(l.max_open_forms))],
        ["Responses a month", (l, c) => shared(c, num(l.max_responses_per_month)), "Team entry and public links together."],
        ["Datasets update from forms", (l) => l.live_datasets, "New responses reach the form's Data Studio dataset, and rounds can be merged."],
        ["Data collectors and double entry", (l) => l.team_tools, "Invite people only to enter data, assign forms with targets, and enter records twice to catch typing errors."],
      ]),
      ...moreRows("People per project", more.people, [
        ["Reviewers", (l) => people(l.reviewer), "Supervisors and others who read, comment and review."],
        ["Editors", (l) => people(l.editor)],
        ["Viewers", (l) => people(l.viewer)],
      ]),
      ...(hasTeam && more.team?.max_guests !== undefined ? [{ group: "People per project", label: "Team guests", hint: "Free seats for people outside the team.", values: pick((c) => (c.audience === "team" ? num(more.team!.max_guests!) : false)) }] : []),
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
      ...(Number.isFinite(n("max_versions_per_dataset")) && r.max_versions_per_dataset !== null ? { max_versions_per_dataset: n("max_versions_per_dataset") } : {}),
    };
  }
  return out;
}

/** The other limit tables' rows, keyed by plan. A table with a missing or odd value for some plan leaves that plan out. */
export function moreLimits(rows: { library?: Record<string, unknown>[] | null; collection?: Record<string, unknown>[] | null; people?: Record<string, unknown>[] | null; team?: Record<string, unknown>[] | null }): MoreLimits {
  const out: MoreLimits = {};
  const n = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const isPlan = (k: unknown): k is PlanKey => PLAN_KEYS.includes(String(k) as PlanKey);
  for (const r of rows.library ?? []) {
    if (!isPlan(r.plan_key)) continue;
    const v = { max_documents: n(r.max_documents), max_storage_bytes: n(r.max_storage_bytes), max_file_bytes: n(r.max_file_bytes) };
    if (Object.values(v).every(Number.isFinite)) (out.library ??= {})[r.plan_key] = v;
  }
  for (const r of rows.collection ?? []) {
    if (!isPlan(r.plan_key)) continue;
    const open = r.max_open_forms === null ? null : n(r.max_open_forms);
    const month = n(r.max_responses_per_month);
    if ((open !== null && !Number.isFinite(open)) || !Number.isFinite(month)) continue;
    (out.collection ??= {})[r.plan_key] = { max_open_forms: open, max_responses_per_month: month, team_tools: r.team_tools === true, live_datasets: r.live_datasets === true };
  }
  const people: Record<string, { reviewer?: number; editor?: number; viewer?: number }> = {};
  for (const r of rows.people ?? []) {
    if (!isPlan(r.plan_key) || !["reviewer", "editor", "viewer"].includes(String(r.role)) || !Number.isFinite(n(r.max_per_project))) continue;
    (people[r.plan_key] ??= {})[String(r.role) as "reviewer"] = n(r.max_per_project);
  }
  for (const [k, v] of Object.entries(people)) {
    (out.people ??= {})[k as PlanKey] = { reviewer: v.reviewer ?? 0, editor: v.editor ?? 0, viewer: v.viewer ?? 0 };
  }
  for (const r of rows.team ?? []) {
    if (r.plan_key !== "team" || !Number.isFinite(n(r.value))) continue;
    if (["max_projects", "max_guests", "max_storage_mb"].includes(String(r.limit_key))) (out.team ??= {})[String(r.limit_key) as "max_projects"] = n(r.value);
  }
  return out;
}
