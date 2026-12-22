"use server";

import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, type AdminSession } from "@/lib/admin/auth";
import { cleanTopic, rowFrom, searchEuropePmc, type FindParams } from "@/lib/leads/find";

// Lead engine, stage 6. A search runs only for a country whose rule allows legitimate interest, checked here on every call; the
// database counts each call against the hourly limit. "Preview" shows what a search would add; "Import" runs the same search
// again on the server (nothing found is taken from the browser) and imports through the usual import function.

export type Preview = {
  papers: number; hits: number; found: number; new: number; known: number; suppressed: number; users: number;
  sample: { name: string | null; institution: string | null; paper: string }[];
};
export type FindState = { ok: true; message: string; preview?: Preview; params?: { country: string; topic: string; since: number; max: number } } | { ok: false; error: string };

type Rule = { country: string; allowed_bases: string[] };
const n = (x: number) => x.toLocaleString("en-GB");

const MOST_PAPERS = 1000;

async function params(s: AdminSession, f: FormData): Promise<FindParams> {
  const country = String(f.get("country") ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new AdminActionError("Choose a country.");
  const rules = await adminRpc<Rule[]>(s, "admin_lead_country_rules");
  if (!rules.find((r) => r.country === country)?.allowed_bases.includes("legitimate_interest")) {
    throw new AdminActionError("That country's rule does not allow outreach without consent, so it cannot be searched.");
  }
  const topic = cleanTopic(String(f.get("topic") ?? ""));
  if (topic.length < 3) throw new AdminActionError("Enter a research topic of at least 3 letters, such as glaucoma or maternal health.");
  const year = new Date().getUTCFullYear();
  const since = Number(f.get("since"));
  if (!Number.isInteger(since) || since < year - 10 || since > year) throw new AdminActionError("Choose how recent the papers should be.");
  const max = Number(f.get("max"));
  if (!Number.isInteger(max) || max < 50 || max > MOST_PAPERS) throw new AdminActionError(`Read between 50 and ${n(MOST_PAPERS)} papers.`);
  return { country, topic, sinceYear: since, maxPapers: max };
}

async function search(p: FindParams) {
  try {
    return await searchEuropePmc(p);
  } catch {
    throw new AdminActionError("Europe PMC did not answer. Nothing was imported. Try again in a few minutes.");
  }
}

export async function findAction(_prev: FindState | undefined, f: FormData): Promise<FindState> {
  try {
    const s = await requireAdminWrite();
    const p = await params(s, f);
    const mode = f.get("mode") === "import" ? "import" : "preview";
    if (mode === "import" && f.get("confirm") !== "on") throw new AdminActionError("Confirm that you checked this country's rule before importing.");
    const start = await adminRpc<{ source: string; max_papers: number; max_rows: number }>(s, "admin_lead_find_start",
      { p_country: p.country, p_topic: p.topic, p_mode: mode, p_ip: await requestIp() });
    p.maxPapers = Math.min(p.maxPapers, start.max_papers);
    const r = await search(p);
    const echo = { country: p.country, topic: p.topic, since: p.sinceYear, max: p.maxPapers };

    if (mode === "preview") {
      const known = await adminRpc<{ leads: string[]; suppressed: string[]; users: string[] }>(s, "admin_leads_known", { p_emails: r.candidates.map((c) => c.email) });
      const skip = new Set([...known.leads, ...known.suppressed, ...known.users]);
      const fresh = r.candidates.filter((c) => !skip.has(c.email));
      return {
        ok: true, params: echo,
        message: `${n(r.papers)} papers read${r.hits > r.papers ? ` of ${n(r.hits)} matching` : ""}. ${n(fresh.length)} authors can be added.`,
        preview: {
          papers: r.papers, hits: r.hits, found: r.candidates.length, new: fresh.length, known: known.leads.length, suppressed: known.suppressed.length, users: known.users.length,
          sample: fresh.slice(0, 10).map((c) => ({ name: c.full_name, institution: c.institution, paper: c.papers[0]?.title ?? "" })),
        },
      };
    }

    if (!r.candidates.length) throw new AdminActionError("This search found no authors with a published address. Nothing was imported.");
    const today = new Date().toISOString().slice(0, 10);
    const rows = r.candidates.slice(0, start.max_rows).map((c) => rowFrom(c, today));
    const res = await adminRpc<{ inserted: number; duplicates: number; suppressed: number; existing_users: number; invalid: number }>(s, "admin_leads_import",
      { p_source: start.source, p_rows: rows, p_ip: await requestIp() });
    revalidatePath("/admin/leads");
    const parts = [`${n(res.inserted)} added`, res.duplicates ? `${n(res.duplicates)} already in the list` : "", res.suppressed ? `${n(res.suppressed)} suppressed` : "",
      res.existing_users ? `${n(res.existing_users)} already have an account` : "", res.invalid ? `${n(res.invalid)} invalid` : ""].filter(Boolean);
    return { ok: true, message: `${parts.join(", ")}. Check their addresses under Checks before drafting.` };
  } catch (e) {
    if (e instanceof AdminActionError) return { ok: false, error: e.message };
    const digest = (e as { digest?: string })?.digest;
    if (typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") || digest === "NEXT_NOT_FOUND")) throw e;
    console.error(JSON.stringify({ evt: "lead_find_failed", err: e instanceof Error ? e.name : "unknown" }));
    return { ok: false, error: "The search could not be run. Nothing was imported." };
  }
}
