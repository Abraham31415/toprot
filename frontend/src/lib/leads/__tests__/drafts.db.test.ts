/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database are untyped JSON and are only read field by field */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
let owner: string;
let viewer: string;
let ready: string;
let fact: string;
const HASH = "a".repeat(64);
const draft = (lead: string, facts: string[]) => ({ p_actor: owner, p_lead: lead, p_facts_hash: HASH, p_subject: "Hello", p_body: "Body {link}", p_follow_up_subject: "Again",
  p_follow_up_body: "Follow {link}", p_facts_used: facts, p_warnings: [], p_model: "claude-haiku-5-5", p_event: null });

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  const source = (await db.rpc("admin_lead_source_save", { p_actor: owner, p_id: null, p_name: "Form", p_kind: "form", p_description: "", p_terms_note: "Opted in on our form.", p_default_basis: "consent" })).id;
  const row = (email: string, score = 70) => ({ email, full_name: "Jane Doe", institution: "Makerere University", country: "UG", position: "phd_candidate", lawful_basis: "consent", consent_at: "2026-11-01T00:00:00Z", score, score_breakdown: {}, facts: [] });
  await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [row("ready@mak.ac.ug"), row("nofacts@mak.ac.ug"), row("unverified@mak.ac.ug")] });
  await db.pool.query("update public.leads set verification_status = 'valid' where email in ('ready@mak.ac.ug', 'nofacts@mak.ac.ug')");
  ready = (await db.pool.query("select id from public.leads where email = 'ready@mak.ac.ug'")).rows[0].id;
  const other = (await db.pool.query("select id from public.leads where email = 'unverified@mak.ac.ug'")).rows[0].id;
  fact = await db.rpc("admin_lead_fact_add", { p_actor: owner, p_lead: ready, p_kind: "verified", p_category: "publication", p_text: "Paper", p_source_url: "https://doi.org/10.1/a" });
  await db.rpc("admin_lead_fact_add", { p_actor: owner, p_lead: ready, p_kind: "reported", p_category: "project", p_text: "Unlinked", p_source_url: null });
  await db.rpc("admin_lead_fact_add", { p_actor: owner, p_lead: other, p_kind: "verified", p_category: "publication", p_text: "Other paper", p_source_url: "https://doi.org/10.1/b" });
}, 120_000);
afterAll(async () => { await db.close(); });

describe("drafts", () => {
  it("offers Claude only contactable leads with verified facts, and only their verified facts", async () => {
    const list = await db.rpc("admin_leads_to_draft", { p_actor: owner, p_limit: 10 });
    expect(list.map((x: any) => x.id)).toEqual([ready]);
    expect(list[0].facts.map((f: any) => f.text)).toEqual(["Paper"]);
    expect(list[0].rejected_drafts).toBe(0);
    const ctx = await db.rpc("admin_lead_draft_context", { p_actor: owner, p_lead: (await db.pool.query("select id from public.leads where email = 'nofacts@mak.ac.ug'")).rows[0].id });
    expect(ctx.block).toBe("too_few_facts");
  });

  it("refuses a draft that cites a fact the lead does not have verified", async () => {
    const reported = (await db.pool.query("select id from public.lead_facts where text = 'Unlinked'")).rows[0].id;
    const elsewhere = (await db.pool.query("select id from public.lead_facts where text = 'Other paper'")).rows[0].id;
    await db.rpcFails("admin_lead_draft_save", draft(ready, [reported]), "draft_cites_unknown_fact");
    await db.rpcFails("admin_lead_draft_save", draft(ready, [elsewhere]), "draft_cites_unknown_fact");
    await db.rpcFails("admin_lead_draft_save", draft(ready, []), "draft_without_facts");
    await db.rpcFails("admin_lead_draft_save", { ...draft(ready, [fact]), p_actor: viewer }, "read_only_admin");
  });

  it("keeps one current draft, re-approval after an edit, and a new draft only after a rejection", async () => {
    const id = await db.rpc("admin_lead_draft_save", draft(ready, [fact]));
    await db.rpcFails("admin_lead_draft_save", draft(ready, [fact]), "draft_not_allowed");
    expect((await db.rpc("admin_lead_draft", { p_actor: owner, p_lead: ready })).facts_used).toEqual([{ id: fact, text: "Paper", source_url: "https://doi.org/10.1/a" }]);

    await db.rpc("admin_lead_draft_decide", { p_actor: owner, p_draft: id, p_decision: "approve", p_reason: null });
    await db.rpc("admin_lead_draft_edit", { p_actor: owner, p_draft: id, p_subject: "Hi", p_body: "New {link}", p_follow_up_subject: "Again", p_follow_up_body: "F {link}" });
    expect(await db.rpc("admin_lead_draft", { p_actor: owner, p_lead: ready })).toMatchObject({ status: "draft", edited: true, subject: "Hi" });

    await db.rpc("admin_suppress", { p_actor: owner, p_email: "ready@mak.ac.ug", p_reason: "requested", p_note: null });
    await db.rpcFails("admin_lead_draft_decide", { p_actor: owner, p_draft: id, p_decision: "approve", p_reason: null }, "draft_not_allowed");
    await db.pool.query("delete from public.email_suppressions where email = 'ready@mak.ac.ug'");

    await db.rpc("admin_lead_draft_decide", { p_actor: owner, p_draft: id, p_decision: "reject", p_reason: "Too formal" });
    expect(await db.rpc("admin_lead_draft", { p_actor: owner, p_lead: ready })).toBeNull();
    expect((await db.rpc("admin_leads_to_draft", { p_actor: owner }))[0].rejected_drafts).toBe(1);
    const list = await db.rpc("admin_lead_drafts", { p_actor: owner, p_status: "rejected" });
    expect(list.counts).toEqual({ draft: 0, approved: 0, rejected: 1 });
    const audit = (await db.pool.query("select action from public.admin_audit_log where action like 'leads.draft%' order by id")).rows.map((r) => r.action);
    expect(audit).toEqual(["leads.draft_write", "leads.draft_approve", "leads.draft_edit", "leads.draft_reject"]);
  });

  it("registers the AI feature for every plan and keeps browser roles out", async () => {
    expect((await db.pool.query("select model_chain[1] as m from public.ai_features where feature_key = 'lead_outreach_draft'")).rows[0].m).toBe("claude-haiku-5-5");
    expect((await db.pool.query("select count(*)::int as n from public.plans where not ('lead_outreach_draft' = any (ai_features))")).rows[0].n).toBe(0);
    await expect(db.asRole("authenticated", owner, "select * from public.lead_drafts")).rejects.toThrow(/permission denied/);
    await expect(db.asRole("authenticated", owner, "select public.admin_lead_drafts($1)", [owner])).rejects.toThrow(/permission denied/);
  });
});
