/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database are untyped JSON and are only read field by field */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
let owner: string;
let viewer: string;
let source: string;

const row = (email: string, over: Record<string, unknown> = {}) => ({
  email, full_name: "Test Person", institution: "Makerere University", country: "UG", position: "phd_candidate", lawful_basis: "consent",
  consent_at: "2026-11-01T00:00:00Z", score: 70, score_breakdown: {}, facts: [], ...over,
});
const id = async (email: string) => (await db.pool.query("select id from public.leads where email = $1", [email])).rows[0].id as string;
const lead = async (email: string) => (await db.pool.query("select * from public.leads where email = $1", [email])).rows[0];
const emails = (rows: any[]) => rows.map((r) => r.email).sort();

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  source = (await db.rpc("admin_lead_source_save", { p_actor: owner, p_id: null, p_name: "Form", p_kind: "form", p_description: "", p_terms_note: "Opted in on our form.", p_default_basis: "consent" })).id;
  await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [
    row("good@mak.ac.ug"), row("low@mak.ac.ug", { score: 50 }), row("noconsent@mak.ac.ug", { consent_at: null }), row("gone@nowhere.example"),
    row("orcid@mak.ac.ug", { profile_url: "https://orcid.org/0000-0002-1825-0097" }),
  ] });
}, 120_000);
afterAll(async () => { await db.close(); });

describe("address checks", () => {
  it("refuses read-only administrators", async () => {
    await db.rpcFails("admin_lead_domain_results", { p_actor: viewer, p_results: [] }, "read_only_admin");
    await db.rpcFails("admin_lead_mailbox_results", { p_actor: viewer, p_results: [] }, "read_only_admin");
    await db.rpcFails("admin_lead_openalex_apply", { p_actor: viewer, p_lead: await id("good@mak.ac.ug"), p_openalex_id: "A5000000001", p_works: 1, p_facts: [], p_score: 70, p_breakdown: {}, p_how: "orcid" }, "read_only_admin");
  });

  it("checks every active lead's domain, and marks a domain that cannot receive mail invalid", async () => {
    expect(emails(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "domain", p_limit: 100 }))).toHaveLength(5);
    const results = ["good@mak.ac.ug", "low@mak.ac.ug", "noconsent@mak.ac.ug", "orcid@mak.ac.ug"].map(async (e) => ({ id: await id(e), ok: true, detail: "ok", score: e === "low@mak.ac.ug" ? 50 : 70, breakdown: {} }));
    const r = await db.rpc("admin_lead_domain_results", { p_actor: owner, p_results: [...(await Promise.all(results)), { id: await id("gone@nowhere.example"), ok: false, detail: "No mail servers", score: 66, breakdown: { contact: 3 } }] });
    expect(r).toEqual({ accepts_mail: 4, no_mail: 1 });
    expect(await lead("gone@nowhere.example")).toMatchObject({ domain_ok: false, verification_status: "invalid", verification_provider: "domain", score: 66 });
    expect(await lead("good@mak.ac.ug")).toMatchObject({ domain_ok: true, verification_status: "unverified" });
    expect(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "domain", p_limit: 100 })).toEqual([]);
  });

  it("sends to the paid check only leads worth contacting, within the monthly limit", async () => {
    // low@ scores under 60, noconsent@ has no consent date, gone@ failed the domain check.
    expect(emails(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "mailbox", p_limit: 500 }))).toEqual(["good@mak.ac.ug", "orcid@mak.ac.ug"]);
    await db.pool.query("update public.billing_settings set value_num = 1 where key = 'lead_zerobounce_monthly_max'");
    expect(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "mailbox", p_limit: 500 })).toHaveLength(1);

    const r = await db.rpc("admin_lead_mailbox_results", { p_actor: owner, p_results: [
      { id: await id("good@mak.ac.ug"), status: "valid", detail: "ZeroBounce: valid", score: 74, breakdown: { contact: 11 } },
      { id: await id("orcid@mak.ac.ug"), status: "spamtrap", detail: "not mapped", score: 70, breakdown: {} },
    ] });
    expect(r).toEqual({ valid: 1 });
    expect(await lead("good@mak.ac.ug")).toMatchObject({ verification_status: "valid", verification_provider: "zerobounce", score: 74 });
    expect((await db.pool.query("select public.lead_block_reason(l) as r from public.leads l where email = 'good@mak.ac.ug'")).rows[0].r).toBeNull();
    // The month's single check is used, so nothing more goes out; and good@ is not checked again.
    expect(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "mailbox", p_limit: 500 })).toEqual([]);
    await db.pool.query("update public.billing_settings set value_num = 2000 where key = 'lead_zerobounce_monthly_max'");
    expect(emails(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "mailbox", p_limit: 500 }))).toEqual(["orcid@mak.ac.ug"]);

    const s = await db.rpc("admin_leads_check_summary", { p_actor: owner });
    expect(s).toMatchObject({ zerobounce_this_month: 1, domain_failed: 1, mailbox_waiting: 1, orcid_waiting: 1, by_status: { valid: 1, invalid: 1, unverified: 3 } });
    const audit = (await db.pool.query("select action from public.admin_audit_log where action like 'leads.check%' order by id")).rows.map((x) => x.action);
    expect(audit).toEqual(["leads.check_domains", "leads.check_mailboxes"]);
  });
});

describe("OpenAlex", () => {
  it("lists leads with an ORCID link, links a record, and never adds the same work twice", async () => {
    expect(emails(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "orcid" }))).toEqual(["orcid@mak.ac.ug"]);
    const leadId = await id("orcid@mak.ac.ug");
    const facts = [{ category: "publication", text: "Paper (2025)", source_url: "https://doi.org/10.1/a" }, { category: "publication", text: "Bad link", source_url: "javascript:x" }];
    expect(await db.rpc("admin_lead_openalex_apply", { p_actor: owner, p_lead: leadId, p_openalex_id: "A5000000001", p_works: 14, p_facts: facts, p_score: 88, p_breakdown: { activity: 13 }, p_how: "orcid" })).toBe(1);
    expect(await db.rpc("admin_lead_openalex_apply", { p_actor: owner, p_lead: leadId, p_openalex_id: "A5000000001", p_works: 14, p_facts: facts, p_score: 88, p_breakdown: { activity: 13 }, p_how: "orcid" })).toBe(0);
    expect(await lead("orcid@mak.ac.ug")).toMatchObject({ openalex_id: "A5000000001", openalex_works: 14, score: 88 });
    expect((await db.pool.query("select kind, source_url from public.lead_facts where lead_id = $1", [leadId])).rows).toEqual([{ kind: "verified", source_url: "https://doi.org/10.1/a" }]);
    expect(await db.rpc("admin_leads_to_check", { p_actor: owner, p_kind: "orcid" })).toEqual([]);
    await db.rpcFails("admin_lead_openalex_apply", { p_actor: owner, p_lead: leadId, p_openalex_id: "W123", p_works: 1, p_facts: [], p_score: 50, p_breakdown: {}, p_how: "orcid" }, "invalid_value");
    await db.rpcFails("admin_lead_openalex_apply", { p_actor: owner, p_lead: leadId, p_openalex_id: "A5000000001", p_works: 1, p_facts: [], p_score: 50, p_breakdown: {}, p_how: "guess" }, "invalid_value");
  });

  it("keeps browser roles out of the new functions", async () => {
    await expect(db.asRole("authenticated", owner, "select public.admin_leads_check_summary($1)", [owner])).rejects.toThrow(/permission denied/);
    await expect(db.asRole("anon", null, "select public.lead_zerobounce_used_this_month()")).rejects.toThrow(/permission denied/);
  });
});
