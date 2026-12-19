"use server";

import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult, type AdminSession } from "@/lib/admin/auth";
import { MAX_FILE_BYTES, prepareImport } from "@/lib/leads/import";
import { scoreLead } from "@/lib/leads/score";
import { BASES, FACT_CATEGORIES, POSITIONS, SOURCE_KINDS, type Basis, type FactCategory, type FactKind, type Position, type SourceKind, type Verification } from "@/lib/leads/types";

// Lead engine, stage 1. Every action re-checks the administrator on the server and refuses read-only roles; the database functions
// check again, apply the hourly limits and write the audit log. Nothing here sends email or calls an AI model.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (x: number) => x.toLocaleString("en-GB");
const id = (f: FormData, k = "id") => { const v = text(f, k); if (!UUID.test(v)) throw new AdminActionError("That record does not exist."); return v; };
const isKey = <T extends object>(o: T, v: string): v is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(o, v);

type Source = { id: string; name: string; kind: SourceKind; default_basis: Basis };
type LeadDetail = {
  lead: { id: string; email: string; position: Position; discipline: string | null; research_interests: string | null; institution: string | null; country: string | null;
          profile_url: string | null; source_ref: string | null; verification_status: Verification };
  source: { kind: SourceKind } | null;
  facts: { kind: FactKind; category: FactCategory; text: string }[];
};

async function loadLead(s: AdminSession, leadId: string): Promise<LeadDetail> {
  const d = await adminRpc<LeadDetail | null>(s, "admin_lead", { p_id: leadId });
  if (!d) throw new AdminActionError("That lead does not exist.");
  return d;
}

/** Scores the lead again from what is stored now, after a fact was added or removed. */
async function rescore(s: AdminSession, leadId: string): Promise<number> {
  const d = await loadLead(s, leadId);
  const r = scoreLead({ ...d.lead, source_kind: d.source?.kind ?? "other", facts: d.facts });
  await adminRpc(s, "admin_lead_rescore", { p_id: leadId, p_score: r.score, p_breakdown: r.breakdown });
  return r.score;
}

export async function saveSourceAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const sid = text(f, "id") || null;
    if (sid && !UUID.test(sid)) throw new AdminActionError("That source does not exist.");
    const name = text(f, "name"); const kind = text(f, "kind"); const basis = text(f, "default_basis");
    if (!name || name.length > 120) throw new AdminActionError("Give the source a name of up to 120 characters.");
    if (!isKey(SOURCE_KINDS, kind)) throw new AdminActionError("Choose what kind of source this is.");
    if (!isKey(BASES, basis)) throw new AdminActionError("Choose the legal basis that usually applies to contacts from this source.");
    const terms = text(f, "terms_note");
    if (terms.length < 10) throw new AdminActionError("Say how these contacts were obtained and on what terms (at least 10 characters). It is kept with every contact from this source.");
    await adminRpc(s, "admin_lead_source_save", { p_id: sid, p_name: name, p_kind: kind, p_description: text(f, "description").slice(0, 2000), p_terms_note: terms.slice(0, 2000), p_default_basis: basis, p_ip: await requestIp() });
    revalidatePath("/admin/leads/settings"); revalidatePath("/admin/leads/import");
    return sid ? "Source saved." : `Source "${name}" added. You can import contacts from it now.`;
  });
}

export async function importAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const sourceId = id(f, "source");
    if (f.get("lawful") !== "on") throw new AdminActionError("Confirm that these contacts were obtained lawfully and that the legal basis is recorded.");
    const sources = await adminRpc<Source[]>(s, "admin_lead_sources");
    const source = sources.find((x) => x.id === sourceId);
    if (!source) throw new AdminActionError("That source does not exist.");
    const basisOverride = text(f, "basis");
    const defaultBasis: Basis = isKey(BASES, basisOverride) ? basisOverride : source.default_basis;

    let csv = text(f, "csv");
    const file = f.get("file");
    if (file && typeof file === "object" && "size" in file && file.size > 0) {
      if (file.size > MAX_FILE_BYTES) throw new AdminActionError("The file is larger than 2 MB. Split it and import the parts.");
      csv = await file.text();
    }
    if (!csv) throw new AdminActionError("Choose a CSV file or paste the rows.");
    if (csv.length > MAX_FILE_BYTES) throw new AdminActionError("That is more than 2 MB of text. Split it and import the parts.");

    const maxRows = 2000;
    const p = prepareImport(csv, { defaultBasis, sourceKind: source.kind, maxRows });
    if ("error" in p) throw new AdminActionError(p.error);
    const local = p.skipped.invalid_email + p.skipped.generic + p.skipped.duplicate_in_file + p.skipped.bad_basis;
    if (p.rows.length === 0) throw new AdminActionError(`No row could be imported: ${n(p.skipped.invalid_email)} without a valid address, ${n(p.skipped.generic)} office or role addresses, ${n(p.skipped.duplicate_in_file)} repeated, ${n(p.skipped.bad_basis)} with an unknown legal basis.`);

    const r = await adminRpc<{ inserted: number; duplicates: number; suppressed: number; existing_users: number; invalid: number }>(s, "admin_leads_import",
      { p_source: sourceId, p_rows: p.rows, p_ip: await requestIp() });
    revalidatePath("/admin/leads");
    const parts = [
      `${n(r.inserted)} added`,
      r.duplicates ? `${n(r.duplicates)} already in the list` : "", r.suppressed ? `${n(r.suppressed)} suppressed` : "",
      r.existing_users ? `${n(r.existing_users)} already have an account` : "", r.invalid + p.skipped.invalid_email ? `${n(r.invalid + p.skipped.invalid_email)} invalid` : "",
      p.skipped.generic ? `${n(p.skipped.generic)} office or role addresses` : "", p.skipped.duplicate_in_file ? `${n(p.skipped.duplicate_in_file)} repeated in the file` : "",
      p.skipped.bad_basis ? `${n(p.skipped.bad_basis)} with an unknown legal basis` : "",
    ].filter(Boolean);
    const unknown = p.unknownColumns.length ? ` Columns not used: ${p.unknownColumns.slice(0, 8).join(", ")}.` : "";
    return `${parts.join(", ")}.${local + r.duplicates + r.suppressed + r.existing_users + r.invalid ? " Skipped rows were not stored." : ""}${unknown}`;
  });
}

export async function updateLeadAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const leadId = id(f);
    const position = text(f, "position"); const basis = text(f, "lawful_basis"); const country = text(f, "country").toUpperCase();
    if (!isKey(POSITIONS, position)) throw new AdminActionError("Choose a position.");
    if (!isKey(BASES, basis)) throw new AdminActionError("Choose the legal basis.");
    if (country && !/^[A-Z]{2}$/.test(country)) throw new AdminActionError("Enter the country as a two-letter code, such as UG or KE.");
    const consent = text(f, "consent_at");
    if (consent && !/^\d{4}-\d{2}-\d{2}$/.test(consent)) throw new AdminActionError("Enter the consent date as a date.");
    const profileUrl = text(f, "profile_url");
    if (profileUrl && !/^https?:\/\/\S+$/.test(profileUrl)) throw new AdminActionError("The profile link must start with https://.");
    const fields = {
      full_name: text(f, "full_name"), institution: text(f, "institution"), country, position, discipline: text(f, "discipline"),
      research_interests: text(f, "research_interests"), profile_url: profileUrl, lawful_basis: basis, basis_evidence: text(f, "basis_evidence"),
      consent_at: consent ? `${consent}T00:00:00Z` : "", notes: text(f, "notes"),
    };
    const d = await loadLead(s, leadId);
    const r = scoreLead({ ...d.lead, ...fields, position, country: country || null, source_kind: d.source?.kind ?? "other", facts: d.facts });
    await adminRpc(s, "admin_lead_update", { p_id: leadId, p_fields: fields, p_score: r.score, p_breakdown: r.breakdown, p_ip: await requestIp() });
    revalidatePath(`/admin/leads/${leadId}`);
    return `Saved. The score is now ${r.score}.`;
  });
}

export async function addFactAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const leadId = id(f, "lead");
    const kind = text(f, "kind"); const category = text(f, "category"); const body = text(f, "text"); const link = text(f, "source_url");
    if (kind !== "verified" && kind !== "reported") throw new AdminActionError("Choose whether you checked this fact yourself.");
    if (!isKey(FACT_CATEGORIES, category)) throw new AdminActionError("Choose what the fact is about.");
    if (!body || body.length > 500) throw new AdminActionError("Write the fact in up to 500 characters.");
    if (kind === "verified" && !/^https?:\/\/\S+$/.test(link)) throw new AdminActionError("A verified fact needs the link to the page that shows it.");
    await adminRpc(s, "admin_lead_fact_add", { p_lead: leadId, p_kind: kind, p_category: category, p_text: body, p_source_url: link || null, p_ip: await requestIp() });
    const score = await rescore(s, leadId);
    revalidatePath(`/admin/leads/${leadId}`);
    return `Fact added. The score is now ${score}.`;
  });
}

export async function deleteFactAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const leadId = await adminRpc<string>(s, "admin_lead_fact_delete", { p_fact: id(f, "fact"), p_ip: await requestIp() });
    const score = await rescore(s, leadId);
    revalidatePath(`/admin/leads/${leadId}`);
    return `Fact removed. The score is now ${score}.`;
  });
}

export async function statusAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const leadId = id(f);
    const status = text(f, "status");
    if (status !== "active" && status !== "excluded") throw new AdminActionError("Choose include or exclude.");
    const reason = text(f, "reason");
    if (status === "excluded" && reason.length < 3) throw new AdminActionError("Say briefly why this lead is excluded.");
    await adminRpc(s, "admin_lead_set_status", { p_id: leadId, p_status: status, p_reason: reason || null, p_ip: await requestIp() });
    revalidatePath(`/admin/leads/${leadId}`); revalidatePath("/admin/leads");
    return status === "excluded" ? "Excluded. This lead will not be contacted." : "Included again.";
  });
}

export async function suppressAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const email = text(f, "email").toLowerCase();
    const reason = text(f, "reason") === "requested" ? "requested" : "manual";
    if (!/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email)) throw new AdminActionError("Enter one valid email address.");
    await adminRpc(s, "admin_suppress", { p_email: email, p_reason: reason, p_note: text(f, "note").slice(0, 500) || null, p_ip: await requestIp() });
    revalidatePath("/admin/leads"); revalidatePath("/admin/leads/settings");
    const leadId = text(f, "lead");
    if (UUID.test(leadId)) revalidatePath(`/admin/leads/${leadId}`);
    return `${email} is suppressed. It will never get outreach, even if it is imported again.`;
  });
}

export async function countryRuleAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const country = text(f, "country").toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) throw new AdminActionError("Enter the country as a two-letter code, such as UG or GB.");
    const bases = [...new Set(f.getAll("bases").map(String).filter((b) => isKey(BASES, b)))];
    await adminRpc(s, "admin_lead_country_rule_set", { p_country: country, p_bases: bases, p_note: text(f, "note").slice(0, 1000), p_ip: await requestIp() });
    revalidatePath("/admin/leads/settings"); revalidatePath("/admin/leads");
    return bases.length ? `${country}: outreach allowed on ${bases.map((b) => BASES[b as Basis].toLowerCase()).join(", ")}.` : `${country} rule removed. Contacts there need consent.`;
  });
}
