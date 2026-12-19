/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database are untyped JSON and are only read field by field */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
let owner: string;
let viewer: string;
let source: string;
let campaign: string;
let slug: string;

const leadId = async (email: string) => (await db.pool.query("select id from public.leads where email = $1", [email])).rows[0].id as string;

async function ready(email: string) {
  await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [{ email, full_name: "Jane Doe", institution: "Makerere University", country: "UG", position: "phd_candidate",
    lawful_basis: "consent", consent_at: "2026-11-01T00:00:00Z", score: 75, score_breakdown: {}, facts: [] }] });
  const id = await leadId(email);
  await db.pool.query("update public.leads set verification_status = 'valid' where id = $1", [id]);
  const fact = await db.rpc("admin_lead_fact_add", { p_actor: owner, p_lead: id, p_kind: "verified", p_category: "publication", p_text: "Paper", p_source_url: `https://doi.org/10.1/${id}` });
  const draft = await db.rpc("admin_lead_draft_save", { p_actor: owner, p_lead: id, p_facts_hash: "b".repeat(64), p_subject: "Your paper", p_body: "Dear Jane {link}", p_follow_up_subject: "Again",
    p_follow_up_body: "Hello again {link}", p_facts_used: [fact], p_warnings: [], p_model: "claude-haiku-5-5", p_event: null });
  await db.rpc("admin_lead_draft_decide", { p_actor: owner, p_draft: draft, p_decision: "approve", p_reason: null });
  return id;
}

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  await db.pool.query("update public.billing_settings set value_num = 1000 where key = 'admin_sensitive_ops_per_hour'");
  source = (await db.rpc("admin_lead_source_save", { p_actor: owner, p_id: null, p_name: "Form", p_kind: "form", p_description: "", p_terms_note: "Opted in.", p_default_basis: "consent" })).id;
  for (const e of ["a@mak.ac.ug", "b@mak.ac.ug", "c@mak.ac.ug"]) await ready(e);
  // Someone who already had an account under c's address before any email went out is not credited.
  await db.pool.query("insert into auth.users (email, created_at) values ('c@mak.ac.ug', now() - interval '30 days')");
  campaign = await db.rpc("admin_outreach_campaign_create", { p_actor: owner, p_name: "January", p_country: null, p_follow_up: false });
  slug = (await db.rpc("admin_outreach_campaign", { p_actor: owner, p_id: campaign })).campaign.slug;
  const n = (await db.rpc("admin_outreach_campaign", { p_actor: owner, p_id: campaign })).audience;
  await db.rpc("admin_outreach_campaign_start", { p_actor: owner, p_id: campaign, p_expected: n });
  const c = await db.rpc("outreach_claim", { p_limit: 50 });
  await db.rpc("outreach_finish", { p_results: c.recipients.map((r: any, i: number) => ({ id: r.id, status: "sent", provider_id: `re_${i}` })) });
}, 120_000);
afterAll(async () => { await db.close(); });

describe("what a campaign brought in", () => {
  it("credits a sign-up by the same address after the email, or by the campaign link, once each", async () => {
    const before = await db.rpc("admin_outreach_campaign_results", { p_actor: owner, p_id: campaign });
    expect(before).toMatchObject({ emailed: 2, emails_sent: 2, signed_up: 0, by_address: 0, by_link: 0 });

    const a = await db.user("A@mak.ac.ug"); // same address, different case
    const other = await db.user("someone@gmail.com");
    await db.pool.query("insert into public.product_events (event, user_id, authenticated, utm_source, utm_medium, utm_campaign) values ('signup_attribution', $1, true, 'outreach', 'email', $2), ('signup_attribution', $3, true, 'outreach', 'email', $2)", [a, slug, other]);
    const unrelated = await db.user("x@gmail.com");
    await db.pool.query("insert into public.product_events (event, user_id, authenticated, utm_source, utm_campaign) values ('signup_attribution', $1, true, 'newsletter', $2)", [unrelated, slug]);

    const r = await db.rpc("admin_outreach_campaign_results", { p_actor: owner, p_id: campaign });
    expect(r).toMatchObject({ signed_up: 2, by_address: 1, by_link: 2, with_project: 0, paid: 0 });
    expect(r.signed_up_leads).toEqual([await leadId("a@mak.ac.ug")]);
  });

  it("prices the emails at the administrator's figure and returns nothing for an unknown campaign", async () => {
    await db.pool.query("update public.billing_settings set value_num = 0.0004 where key = 'lead_cost_per_email_usd'");
    expect(Number((await db.rpc("admin_outreach_campaign_results", { p_actor: owner, p_id: campaign })).email_cost_usd)).toBeCloseTo(0.0008);
    expect(await db.rpc("admin_outreach_campaign_results", { p_actor: owner, p_id: "00000000-0000-0000-0000-000000000000" })).toBeNull();
  });
});

describe("the results overview", () => {
  it("adds up people, checks and costs across campaigns", async () => {
    await db.rpc("admin_lead_mailbox_results", { p_actor: owner, p_results: [{ id: await leadId("a@mak.ac.ug"), status: "valid", detail: "", score: 75, breakdown: {} }, { id: await leadId("b@mak.ac.ug"), status: "risky", detail: "", score: 70, breakdown: {} }] });
    await db.pool.query("update public.billing_settings set value_num = 0.01 where key = 'lead_cost_per_mailbox_check_usd'");
    const r = await db.rpc("admin_lead_results", { p_actor: viewer });
    expect(r).toMatchObject({ target: 2000, emailed: 2, people: { signed_up: 2 } });
    expect(r.costs).toMatchObject({ mailbox_checks: 2, emails_sent: 2, drafts_written: 3 });
    expect(Number(r.costs.check_price_usd)).toBe(0.01);
    expect(r.campaigns).toHaveLength(1);
    expect(r.campaigns[0]).toMatchObject({ slug, results: { signed_up: 2 } });
  });
});

describe("lead settings", () => {
  it("can be changed in Settings within limits, with a reason, by a writing administrator", async () => {
    const set = (key: string, value: number, actor = owner) => db.rpc("admin_set_setting", { p_actor: actor, p_scope: "billing", p_key: key, p_value: value, p_reason: "Testing the lead limits" });
    await set("lead_outreach_daily_max", 25);
    expect(Number((await db.pool.query("select value_num from public.billing_settings where key = 'lead_outreach_daily_max'")).rows[0].value_num)).toBe(25);
    await set("lead_cost_per_email_usd", 0.0009);
    await db.rpcFails("admin_set_setting", { p_actor: owner, p_scope: "billing", p_key: "lead_follow_up_days", p_value: 2.5, p_reason: "Testing the lead limits" }, "invalid_value");
    await db.rpcFails("admin_set_setting", { p_actor: owner, p_scope: "billing", p_key: "lead_follow_up_days", p_value: 90, p_reason: "Testing the lead limits" }, "invalid_value");
    await db.rpcFails("admin_set_setting", { p_actor: owner, p_scope: "billing", p_key: "lead_target", p_value: 0, p_reason: "Testing the lead limits" }, "invalid_value");
    await db.rpcFails("admin_set_setting", { p_actor: owner, p_scope: "billing", p_key: "lead_import_max_rows", p_value: 10, p_reason: "Testing the lead limits" }, "setting_not_editable");
    await db.rpcFails("admin_set_setting", { p_actor: viewer, p_scope: "billing", p_key: "lead_target", p_value: 100, p_reason: "Testing the lead limits" }, "read_only_admin");
    // Existing settings behave as before.
    await set("collab_resend_daily_limit", 100);
  });
});
