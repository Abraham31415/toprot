/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database are untyped JSON and are only read field by field */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
let owner: string;
let viewer: string;
let source: string;

const row = (email: string, over: Record<string, unknown> = {}) => ({
  email, full_name: "Test Person", institution: "Makerere University", country: "UG", position: "phd_candidate", discipline: "Epidemiology",
  lawful_basis: "consent", consent_at: "2026-11-01T00:00:00Z", score: 70, score_breakdown: { activity: 13 }, facts: [], ...over,
});
const lead = async (email: string) => (await db.pool.query("select * from public.leads where email = $1", [email])).rows[0];
const reason = async (email: string) => (await db.pool.query("select public.lead_block_reason(l) as r from public.leads l where email = $1", [email])).rows[0].r;

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  source = (await db.rpc("admin_lead_source_save", { p_actor: owner, p_id: null, p_name: "Department sign-up form", p_kind: "form", p_description: "",
    p_terms_note: "People ticked a box to hear about ToProt.", p_default_basis: "consent" })).id;
}, 120_000);
afterAll(async () => { await db.close(); });

describe("access", () => {
  it("lets only administrators read, and only writing administrators change", async () => {
    const plain = await db.user();
    await db.rpcFails("admin_leads_overview", { p_actor: plain }, "not_admin");
    await db.rpcFails("admin_leads_import", { p_actor: viewer, p_source: source, p_rows: [row("v@x.org")] }, "read_only_admin");
    await db.rpcFails("admin_suppress", { p_actor: viewer, p_email: "v@x.org", p_reason: "manual", p_note: null }, "read_only_admin");
    await db.rpcFails("admin_lead_country_rule_set", { p_actor: viewer, p_country: "GB", p_bases: ["consent"], p_note: "" }, "read_only_admin");
    expect((await db.rpc("admin_leads_overview", { p_actor: viewer })).total).toBeTypeOf("number");
  });

  it("keeps browser roles out of the lead tables and functions", async () => {
    for (const t of ["leads", "lead_sources", "lead_facts", "email_suppressions", "lead_country_rules"]) {
      await expect(db.asRole("authenticated", owner, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
      await expect(db.asRole("anon", null, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
    }
    await expect(db.asRole("authenticated", owner, "select public.admin_leads_overview($1)", [owner])).rejects.toThrow(/permission denied/);
  });
});

describe("import", () => {
  it("adds new leads and skips duplicates, suppressed addresses, existing accounts and invalid rows, with an audit entry", async () => {
    await db.user("member@mak.ac.ug");
    await db.rpc("admin_suppress", { p_actor: owner, p_email: "Gone@Mak.ac.ug", p_reason: "requested", p_note: "asked by phone" });
    await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [row("first@mak.ac.ug")] });
    const r = await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [
      row("first@mak.ac.ug"), row("gone@mak.ac.ug"), row("member@mak.ac.ug"), row("bad"), row("nobasis@x.org", { lawful_basis: "purchased" }),
      row("new@mak.ac.ug", { facts: [{ kind: "verified", category: "publication", text: "A paper", source_url: "https://example.org/p" },
                                     { kind: "verified", category: "project", text: "No link", source_url: null },
                                     { kind: "inferred", category: "interest", text: "A guess", source_url: null }] }),
    ] });
    expect(r).toEqual({ inserted: 1, duplicates: 1, suppressed: 1, existing_users: 1, invalid: 2 });
    const facts = (await db.pool.query("select kind, text from public.lead_facts f join public.leads l on l.id = f.lead_id where l.email = 'new@mak.ac.ug' order by text")).rows;
    expect(facts).toEqual([{ kind: "verified", text: "A paper" }, { kind: "reported", text: "No link" }]);
    const audit = (await db.pool.query("select details from public.admin_audit_log where action = 'leads.import' order by id desc limit 1")).rows[0].details;
    expect(audit).toMatchObject({ inserted: 1, duplicates: 1, suppressed: 1, existing_users: 1, invalid: 2 });
  });

  it("refuses an unknown source and more rows than allowed", async () => {
    await db.rpcFails("admin_leads_import", { p_actor: owner, p_source: "00000000-0000-4000-8000-000000000000", p_rows: [row("x@y.org")] }, "unknown_source");
    await db.pool.query("update public.billing_settings set value_num = 1 where key = 'lead_import_max_rows'");
    await db.rpcFails("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [row("a@y.org"), row("b@y.org")] }, "too_many_rows");
    await db.pool.query("update public.billing_settings set value_num = 2000 where key = 'lead_import_max_rows'");
  });
});

describe("who may be contacted", () => {
  it("needs consent in a country without a rule, and follows a country rule once set", async () => {
    await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [
      row("li@uni.ac.uk", { country: "GB", lawful_basis: "legitimate_interest", consent_at: null }),
      row("noconsent@mak.ac.ug", { consent_at: null }),
      row("low@mak.ac.ug", { score: 30 }),
    ] });
    expect(await reason("li@uni.ac.uk")).toBe("basis_not_allowed");
    expect(await reason("noconsent@mak.ac.ug")).toBe("consent_not_recorded");
    expect(await reason("low@mak.ac.ug")).toBe("score_too_low");
    expect(await reason("first@mak.ac.ug")).toBe("not_verified");

    await db.rpc("admin_lead_country_rule_set", { p_actor: owner, p_country: "gb", p_bases: ["consent", "legitimate_interest"], p_note: "Checked with counsel" });
    expect(await reason("li@uni.ac.uk")).toBe("not_verified");
    await db.rpc("admin_lead_country_rule_set", { p_actor: owner, p_country: "GB", p_bases: [], p_note: "" });
    expect(await reason("li@uni.ac.uk")).toBe("basis_not_allowed");
  });

  it("is eligible only once verified, and never once excluded or suppressed", async () => {
    await db.pool.query("update public.leads set verification_status = 'valid' where email = 'first@mak.ac.ug'");
    expect(await reason("first@mak.ac.ug")).toBeNull();
    const page = await db.rpc("admin_leads_page", { p_actor: owner, p_view: "eligible" });
    expect(page.rows.map((x: any) => x.email)).toEqual(["first@mak.ac.ug"]);

    const id = (await lead("first@mak.ac.ug")).id;
    await db.rpcFails("admin_lead_set_status", { p_actor: owner, p_id: id, p_status: "excluded", p_reason: "" }, "exclude_reason_required");
    await db.rpc("admin_lead_set_status", { p_actor: owner, p_id: id, p_status: "excluded", p_reason: "Left the university" });
    expect(await reason("first@mak.ac.ug")).toBe("excluded");
    await db.rpc("admin_lead_set_status", { p_actor: owner, p_id: id, p_status: "active", p_reason: null });
    await db.rpc("admin_suppress", { p_actor: owner, p_email: "first@mak.ac.ug", p_reason: "manual", p_note: null });
    expect(await reason("first@mak.ac.ug")).toBe("suppressed");
    expect((await db.rpc("admin_leads_overview", { p_actor: owner })).eligible).toBe(0);
  });
});

describe("facts and edits", () => {
  it("needs a link for a verified fact, never accepts an inferred one from a person, and audits changes", async () => {
    const id = (await lead("new@mak.ac.ug")).id;
    await db.rpcFails("admin_lead_fact_add", { p_actor: owner, p_lead: id, p_kind: "verified", p_category: "publication", p_text: "Paper", p_source_url: null }, "verified_needs_link");
    await db.rpcFails("admin_lead_fact_add", { p_actor: owner, p_lead: id, p_kind: "inferred", p_category: "interest", p_text: "Guess", p_source_url: null }, "invalid_fact_kind");
    const fact = await db.rpc("admin_lead_fact_add", { p_actor: owner, p_lead: id, p_kind: "verified", p_category: "project", p_text: "Trial", p_source_url: "https://example.org/t" });
    expect(await db.rpc("admin_lead_fact_delete", { p_actor: owner, p_fact: fact })).toBe(id);
    await db.rpc("admin_lead_update", { p_actor: owner, p_id: id, p_fields: { full_name: "New Name", country: "ke", position: "lecturer_supervisor", lawful_basis: "consent", consent_at: "" }, p_score: 55, p_breakdown: { role: 16 } });
    expect(await lead("new@mak.ac.ug")).toMatchObject({ full_name: "New Name", country: "KE", position: "lecturer_supervisor", score: 55, consent_at: null });
    const actions = (await db.pool.query("select action from public.admin_audit_log where target_id = $1 order by id", [id])).rows.map((r) => r.action);
    expect(actions).toEqual(["leads.fact_add", "leads.fact_delete", "leads.edit"]);
  });

  it("counts as qualified only leads that score 60 or more and could lawfully be contacted once verified", async () => {
    await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [row("ok@mak.ac.ug"), row("ok2@uon.ac.ke", { country: "KE", position: "masters_student" })] });
    const o = await db.rpc("admin_leads_overview", { p_actor: owner });
    expect(o.target).toBe(2000);
    // Not qualified: first@ is suppressed, li@ has a basis not allowed in GB, noconsent@ has no consent date, new@ scores 55, low@ scores 30.
    expect(o.qualified).toBe(2);
    expect(o.by_country.find((x: any) => x.key === "UG")).toMatchObject({ qualified: 1 });
    expect(o.by_position.find((x: any) => x.key === "masters_student")).toMatchObject({ qualified: 1 });
    expect(o.blocked).toEqual({ suppressed: 1, consent_not_recorded: 2, score_too_low: 1, basis_not_allowed: 1, not_verified: 2 });
    const q = await db.rpc("admin_leads_page", { p_actor: owner, p_view: "qualified" });
    expect(q.rows.map((x: any) => x.email).sort()).toEqual(["ok2@uon.ac.ke", "ok@mak.ac.ug"]);
  });
});
