import { SITE_URL } from "@/lib/site";
import { planTitle } from "@/lib/billing/plan-name";
import { broadcastText, firstName, type BroadcastKind } from "@/lib/broadcast/compose";

// What one automatic email looks like. The database chooses who gets which email and supplies the raw facts (credits in
// micro-credits, dates, prices in USD); this turns them into words, fills the {placeholders} and adds the same footer as group email
// (product news carries the person's own unsubscribe link). A line whose placeholder has no value is left out, so "{project_title}
// is saved where you left it" disappears for someone with no project.

export type LifecycleKind = BroadcastKind;
type Raw = Record<string, unknown>;

/** The placeholders each email may use. Anything else in the wording is refused when it is saved. */
export const PLACEHOLDERS: Record<string, readonly string[]> = {
  welcome: ["free_projects", "intro_credits"],
  welcome_supervisor: [],
  first_project: [],
  three_things: ["project_title", "project_link"],
  come_back: ["project_title", "project_link"],
  credits_bought: ["credits", "expiry_date", "credits_place", "billing_link"],
  paid_welcome: ["plan_name", "plan_bullets"],
  paid_credits_low: ["credits_left", "monthly_credits", "renewal_date", "pack_months"],
  credits_expiring: ["credits", "expiry_date"],
  plan_cancelled: ["plan_name", "end_date", "free_projects", "purchased_credits_line"],
  plan_ended: ["plan_name", "end_date", "purchased_credits_line"],
  free_credits_low: ["credits_left", "intro_credits", "pro_credits"],
  project_limit: ["free_projects", "pro_projects", "pro_credits", "pro_price"],
  free_credits_used: ["intro_credits", "pro_credits", "pro_price"],
  pro_value: ["project_title", "pro_credits", "pro_projects", "pro_price"],
  teams: ["member_count", "project_title", "team_credits", "team_price", "seat_price"],
};
/** Placeholders every email may use. */
export const ALWAYS = ["first_name", "site"] as const;

const num = (x: unknown) => (typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN);
const count = (x: unknown) => (Number.isFinite(num(x)) ? Math.floor(num(x)).toLocaleString("en-GB") : "");
const credits = (mcr: unknown) => (Number.isFinite(num(mcr)) ? Math.floor(num(mcr) / 1000).toLocaleString("en-GB") : "");
const usd = (x: unknown) => {
  const n = num(x);
  return Number.isFinite(n) ? `$${Number.isInteger(n) ? n.toLocaleString("en-GB") : n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "";
};
export const longDate = (x: unknown) => {
  const d = typeof x === "string" || x instanceof Date ? new Date(x) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
};
const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");

/** The words for each placeholder, from the database's facts about the person and the plans. */
export function lifecycleValues(vars: Raw, globals: Raw, site = SITE_URL): Record<string, string> {
  const projectId = text(vars.project_id);
  const purchased = Math.floor(num(vars.purchased_mcr) / 1000);
  const billingPath = text(vars.billing_path);
  return {
    site,
    free_projects: count(globals.free_projects), intro_credits: count(globals.intro_credits), pro_projects: count(globals.pro_projects),
    pro_credits: count(globals.pro_credits), team_credits: count(globals.team_credits), pack_months: count(globals.pack_months),
    pro_price: usd(globals.pro_price), team_price: usd(globals.team_price), seat_price: usd(globals.seat_price),
    project_title: text(vars.project_title),
    project_link: projectId ? `${site}/studies/${projectId}` : text(vars.project_link),
    member_count: count(vars.member_count),
    credits_place: text(vars.credits_place),
    billing_link: /^\/[a-z0-9/_-]*$/i.test(billingPath) ? `${site}${billingPath}` : "",
    plan_name: planTitle(text(vars.plan_name)), plan_bullets: text(vars.plan_bullets),
    credits_left: credits(vars.credits_mcr), credits: credits(vars.credits_mcr), monthly_credits: count(vars.monthly_credits),
    renewal_date: longDate(vars.renewal_date), expiry_date: longDate(vars.expiry_date), end_date: longDate(vars.end_date),
    purchased_credits_line: purchased >= 1 && longDate(vars.purchased_until)
      ? `Your ${purchased.toLocaleString("en-GB")} purchased AI credits stay usable until ${longDate(vars.purchased_until)}.` : "",
  };
}

const PH = /\{([a-z_]+)\}/g;

/** Placeholders in the wording that this email cannot fill. Empty when the wording is fine. */
export function unknownPlaceholders(key: string, ...parts: string[]): string[] {
  const allowed = new Set<string>([...ALWAYS, ...(PLACEHOLDERS[key] ?? [])]);
  return [...new Set(parts.flatMap((p) => [...p.matchAll(PH)].map((m) => m[1])))].filter((p) => !allowed.has(p));
}

function fill(s: string, values: Record<string, string>): { out: string; missing: boolean } {
  let missing = false;
  const out = s.replace(PH, (whole, k: string) => {
    if (k === "first_name") return whole; // filled with the footer, by broadcastText
    const v = values[k];
    if (v === undefined || v === "") { missing = true; return ""; }
    return v;
  });
  return { out, missing };
}

/** The subject and text of one person's email. token null means a test copy (the footer shows where their own link will be). */
export function renderLifecycle(
  input: { subject: string; body: string; kind: LifecycleKind; name: string | null; token: string | null; vars: Raw; globals: Raw },
  site = SITE_URL,
): { subject: string; text: string } {
  const values = lifecycleValues(input.vars, input.globals, site);
  const lines: string[] = [];
  for (const line of input.body.replace(/\r\n?/g, "\n").split("\n")) {
    const f = fill(line, values);
    if (f.missing) continue;
    lines.push(f.out);
  }
  const body = lines.join("\n").replace(/\n{3,}/g, "\n\n");
  const subject = fill(input.subject, values).out.replace(/\s{2,}/g, " ").trim();
  return {
    subject: subject.replaceAll("{first_name}", firstName(input.name)),
    text: broadcastText({ body, kind: input.kind, name: input.name, token: input.token }, site),
  };
}

/** Made-up facts for previews and test copies, so every placeholder shows something realistic. */
export function sampleVars(site = SITE_URL, now = new Date()): Raw {
  const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  return {
    project_title: "Malaria prevalence among school children in Kampala", project_id: null, project_link: `${site}/dashboard`, member_count: 3,
    plan_name: "ToProt Pro", plan_bullets: "- Up to 25 projects\n- The full AI research assistant, PDF questions and paper comparison",
    credits_mcr: 25_000, monthly_credits: 2000, renewal_date: inDays(12), expiry_date: inDays(10), end_date: inDays(20),
    purchased_mcr: 500_000, purchased_until: inDays(200), credits_place: "your account", billing_path: "/billing",
  };
}
