"use server";

import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdmin, requireAdminWrite, runAdminAction, type ActionResult, type AdminSession } from "@/lib/admin/auth";
import { checkDomain, mapLimit, zeroBounceBatch, ZB_BATCH } from "@/lib/leads/checks";
import { authorById, authorByOrcid, factsFrom, orcidOf, recentWorks, searchAuthors, type Author } from "@/lib/leads/openalex";
import { scoreLead } from "@/lib/leads/score";
import type { FactCategory, FactKind, Position, SourceKind, Verification } from "@/lib/leads/types";

// Lead engine, stage 2: address checks and OpenAlex. Every action re-checks the administrator and refuses read-only roles; the
// database picks which leads to check (so nothing outside its rules is ever sent to a paid service), applies the hourly and monthly
// limits and writes the audit log. Nothing here sends email.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (x: number) => x.toLocaleString("en-GB");

type CheckRow = {
  id: string; email: string; full_name: string | null; institution: string | null; country: string | null; position: Position; discipline: string | null;
  research_interests: string | null; profile_url: string | null; source_ref: string | null; verification_status: Verification; source_kind: SourceKind | null;
  facts: { kind: FactKind; category: FactCategory; text: string }[];
};

const rescore = (l: CheckRow, over: { verification_status?: Verification; facts?: CheckRow["facts"] } = {}) =>
  scoreLead({ ...l, source_kind: l.source_kind ?? "other", verification_status: over.verification_status ?? l.verification_status, facts: [...l.facts, ...(over.facts ?? [])] });

const toCheck = (s: AdminSession, kind: "domain" | "mailbox" | "orcid", limit: number) => adminRpc<CheckRow[]>(s, "admin_leads_to_check", { p_kind: kind, p_limit: limit });

export async function domainChecksAction(prev: ActionResult | undefined): Promise<ActionResult> {
  void prev; // useActionState passes the last result; this action does not need it.
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const rows = await toCheck(s, "domain", 200);
    if (rows.length === 0) return "Every active lead's domain has been checked recently.";
    const checked = await mapLimit(rows, 10, async (l) => ({ l, d: await checkDomain(l.email) }));
    const results = checked.filter((x) => x.d.ok !== null).map(({ l, d }) => {
      const r = rescore(l, d.ok ? {} : { verification_status: "invalid" });
      return { id: l.id, ok: d.ok, detail: d.detail, score: r.score, breakdown: r.breakdown };
    });
    const skipped = rows.length - results.length;
    const r = await adminRpc<{ accepts_mail: number; no_mail: number }>(s, "admin_lead_domain_results", { p_results: results, p_ip: await requestIp() });
    revalidatePath("/admin/leads"); revalidatePath("/admin/leads/checks");
    return `${n(r.accepts_mail)} domains can receive email and ${n(r.no_mail)} cannot (those leads are marked invalid).${skipped ? ` ${n(skipped)} lookups failed and will be tried next time.` : ""}`;
  });
}

export async function mailboxChecksAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    if (f.get("spend") !== "on") throw new AdminActionError("Confirm that ZeroBounce may use one credit per address checked.");
    if (!process.env.ZEROBOUNCE_API_KEY?.trim()) throw new AdminActionError("Mailbox checks are not set up: add ZEROBOUNCE_API_KEY in Vercel and redeploy.");
    const rows = await toCheck(s, "mailbox", 500);
    if (rows.length === 0) return "No lead needs a mailbox check now (or this month's ZeroBounce limit is reached).";
    const byEmail = new Map(rows.map((l) => [l.email, l]));
    const results: { id: string; status: string; detail: string; score: number; breakdown: object }[] = [];
    let failure: string | null = null;
    for (let i = 0; i < rows.length; i += ZB_BATCH) {
      const zb = await zeroBounceBatch(rows.slice(i, i + ZB_BATCH).map((l) => l.email));
      if (zb.status !== "ok") { failure = zb.status === "failed" ? zb.error : "ZEROBOUNCE_API_KEY is not set"; break; }
      for (const x of zb.results) {
        const l = byEmail.get(x.email);
        if (!l) continue;
        const r = rescore(l, { verification_status: x.status });
        results.push({ id: l.id, status: x.status, detail: x.detail, score: r.score, breakdown: r.breakdown });
      }
    }
    if (results.length === 0) throw new AdminActionError(`Nothing was checked: ${failure ?? "ZeroBounce returned no results"}. No credits should have been used for addresses without a result.`);
    const c = await adminRpc<Record<string, number>>(s, "admin_lead_mailbox_results", { p_results: results, p_ip: await requestIp() });
    revalidatePath("/admin/leads"); revalidatePath("/admin/leads/checks");
    const parts = (["valid", "risky", "unknown", "invalid"] as const).filter((k) => c[k]).map((k) => `${n(c[k])} ${k}`);
    return `Checked ${n(results.length)} addresses: ${parts.join(", ") || "no results"}.${failure ? ` The run stopped early: ${failure}.` : ""}`;
  });
}

async function applyAuthor(s: AdminSession, l: CheckRow, a: Author, how: "orcid" | "confirmed"): Promise<number> {
  const w = await recentWorks(a.id, 3);
  if (w.status !== "ok") throw new AdminActionError(w.error);
  const facts = factsFrom(w.value);
  const r = rescore(l, { facts: facts.map((x) => ({ kind: "verified" as const, category: x.category, text: x.text })) });
  return adminRpc<number>(s, "admin_lead_openalex_apply", { p_lead: l.id, p_openalex_id: a.id, p_works: a.works, p_facts: facts, p_score: r.score, p_breakdown: r.breakdown, p_how: how, p_ip: await requestIp() });
}

/** Leads with an ORCID link: the OpenAlex record with the same ORCID is used without asking, because it is the same person. */
export async function orcidMatchAction(prev: ActionResult | undefined): Promise<ActionResult> {
  void prev; // useActionState passes the last result; this action does not need it.
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const rows = await toCheck(s, "orcid", 25);
    if (rows.length === 0) return "No lead with an ORCID link is waiting for OpenAlex.";
    let matched = 0; let none = 0; let facts = 0; let failure: string | null = null;
    for (const l of rows) {
      const orcid = orcidOf(l.profile_url);
      const a = orcid ? await authorByOrcid(orcid) : { status: "ok" as const, value: null };
      if (a.status !== "ok") { failure = a.error; break; }
      if (!a.value) { await adminRpc(s, "admin_lead_openalex_none", { p_id: l.id }); none++; continue; }
      facts += await applyAuthor(s, l, a.value, "orcid");
      matched++;
    }
    revalidatePath("/admin/leads"); revalidatePath("/admin/leads/checks");
    return `${n(matched)} matched by ORCID, with ${n(facts)} recent works added as verified facts; ${n(none)} have no OpenAlex record.${failure ? ` Stopped early: ${failure}` : ""}`;
  });
}

export type Candidate = Author & { fit: "match" | "country" | "none" };
export type LookupResult = { ok: true; candidates: Candidate[]; orcid: Candidate | null } | { ok: false; error: string };

/** Candidates for one lead, for an administrator to choose from. Reads only; nothing is saved. */
export async function openAlexLookupAction(leadId: string): Promise<LookupResult> {
  try {
    const s = await requireAdmin();
    if (!UUID.test(leadId)) return { ok: false, error: "That lead does not exist." };
    const d = await adminRpc<{ lead: CheckRow } | null>(s, "admin_lead", { p_id: leadId });
    if (!d) return { ok: false, error: "That lead does not exist." };
    const orcid = orcidOf(d.lead.profile_url);
    if (orcid) {
      const a = await authorByOrcid(orcid);
      if (a.status !== "ok") return { ok: false, error: a.error };
      if (a.value) return { ok: true, candidates: [], orcid: { ...a.value, fit: "match" } };
    }
    if (!d.lead.full_name) return { ok: false, error: "Add the person's full name first, so OpenAlex can be searched." };
    const r = await searchAuthors(d.lead.full_name, d.lead.institution, d.lead.country);
    return r.status === "ok" ? { ok: true, candidates: r.value, orcid: null } : { ok: false, error: r.error };
  } catch (e) {
    if (e instanceof AdminActionError) return { ok: false, error: e.message };
    const digest = (e as { digest?: string })?.digest;
    if (typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))) throw e;
    return { ok: false, error: "OpenAlex could not be searched. Try again." };
  }
}

export async function openAlexConfirmAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const leadId = String(f.get("lead") ?? ""); const authorId = String(f.get("author") ?? "");
    if (!UUID.test(leadId) || !/^A\d{4,15}$/.test(authorId)) throw new AdminActionError("That record does not exist.");
    if (f.get("same") !== "on") throw new AdminActionError("Confirm that this record is the same person.");
    const rows = await adminRpc<{ lead: CheckRow; source: { kind: SourceKind } | null; facts: CheckRow["facts"] } | null>(s, "admin_lead", { p_id: leadId });
    if (!rows) throw new AdminActionError("That lead does not exist.");
    const a = await authorById(authorId);
    if (a.status !== "ok") throw new AdminActionError(a.error);
    if (!a.value) throw new AdminActionError("OpenAlex has no such author record.");
    const l: CheckRow = { ...rows.lead, source_kind: rows.source?.kind ?? "other", facts: rows.facts };
    const added = await applyAuthor(s, l, a.value, "confirmed");
    revalidatePath(`/admin/leads/${leadId}`);
    return `Linked to ${a.value.name}'s OpenAlex record (${n(a.value.works)} works). ${n(added)} recent works added as verified facts.`;
  });
}

export async function openAlexNoneAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const leadId = String(f.get("lead") ?? "");
    if (!UUID.test(leadId)) throw new AdminActionError("That lead does not exist.");
    await adminRpc(s, "admin_lead_openalex_none", { p_id: leadId, p_ip: await requestIp() });
    revalidatePath(`/admin/leads/${leadId}`);
    return "Noted: none of these is the same person. Nothing was added.";
  });
}
