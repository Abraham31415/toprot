/* eslint-disable @typescript-eslint/no-explicit-any -- rows from the database are untyped JSON and are only read field by field */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";

let db: AdminDb;
let owner: string;
let viewer: string;
let source: string;

const leadId = async (email: string) => (await db.pool.query("select id from public.leads where email = $1", [email])).rows[0].id as string;
const recipient = async (email: string, step = "first") => (await db.pool.query("select * from public.outreach_recipients where email = $1 and step = $2 order by sent_at nulls last limit 1", [email, step])).rows[0];
const setting = (key: string, v: number) => db.pool.query("update public.billing_settings set value_num = $2 where key = $1", [key, v]);

/** A contactable lead with an approved draft. */
async function ready(email: string, country = "UG") {
  await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: [{ email, full_name: "Jane Doe", institution: "Makerere University", country, position: "phd_candidate",
    lawful_basis: "consent", consent_at: "2026-11-01T00:00:00Z", score: 75, score_breakdown: {}, facts: [] }] });
  const id = await leadId(email);
  await db.pool.query("update public.leads set verification_status = 'valid' where id = $1", [id]);
  const fact = await db.rpc("admin_lead_fact_add", { p_actor: owner, p_lead: id, p_kind: "verified", p_category: "publication", p_text: "Paper", p_source_url: `https://doi.org/10.1/${id}` });
  const draft = await db.rpc("admin_lead_draft_save", { p_actor: owner, p_lead: id, p_facts_hash: "b".repeat(64), p_subject: "Your paper", p_body: "Dear Jane {link}", p_follow_up_subject: "Again",
    p_follow_up_body: "Hello again {link}", p_facts_used: [fact], p_warnings: [], p_model: "claude-haiku-5-5", p_event: null });
  await db.rpc("admin_lead_draft_decide", { p_actor: owner, p_draft: draft, p_decision: "approve", p_reason: null });
  return id;
}
async function sendAll(limit = 50) {
  const c = await db.rpc("outreach_claim", { p_limit: limit });
  if (c.recipients.length) await db.rpc("outreach_finish", { p_results: c.recipients.map((r: any, i: number) => ({ id: r.id, status: "sent", provider_id: `re_${r.email}_${r.step}_${i}` })) });
  return c.recipients;
}

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
  await db.pool.query("update public.billing_settings set value_num = 1000 where key = 'admin_sensitive_ops_per_hour'");
  source = (await db.rpc("admin_lead_source_save", { p_actor: owner, p_id: null, p_name: "Form", p_kind: "form", p_description: "", p_terms_note: "Opted in on our form.", p_default_basis: "consent" })).id;
  for (const e of ["a@mak.ac.ug", "b@mak.ac.ug", "c@mak.ac.ug"]) await ready(e);
  await ready("k@uon.ac.ke", "KE");
}, 120_000);
afterAll(async () => { await db.close(); });

describe("starting a campaign", () => {
  it("needs a writing administrator and the exact number of recipients that was shown", async () => {
    await db.rpcFails("admin_outreach_campaign_create", { p_actor: viewer, p_name: "x", p_country: null, p_follow_up: true }, "read_only_admin");
    const id = await db.rpc("admin_outreach_campaign_create", { p_actor: owner, p_name: "Uganda January", p_country: "ug", p_follow_up: true });
    const c = await db.rpc("admin_outreach_campaign", { p_actor: owner, p_id: id });
    expect(c.audience).toBe(3);
    expect(c.campaign.slug).toMatch(/^uganda-january-[0-9a-f]{6}$/);
    expect(await db.rpc("outreach_claim", { p_limit: 50 })).toEqual({ recipients: [] }); // nothing goes from a campaign that has not started
    await db.rpcFails("admin_outreach_campaign_start", { p_actor: owner, p_id: id, p_expected: 4 }, "audience_changed");
    expect(await db.rpc("admin_outreach_campaign_start", { p_actor: owner, p_id: id, p_expected: 3 })).toMatchObject({ first_queued: 3 });
    await db.rpcFails("admin_outreach_campaign_start", { p_actor: owner, p_id: id, p_expected: 3 }, "campaign_not_draft");
    // A second campaign cannot reach the same people again.
    const again = await db.rpc("admin_outreach_campaign_create", { p_actor: owner, p_name: "All", p_country: null, p_follow_up: false });
    expect((await db.rpc("admin_outreach_campaign", { p_actor: owner, p_id: again })).audience).toBe(1);
  });
});

describe("sending", () => {
  it("keeps to the daily outreach limit and leaves the reserve for other mail", async () => {
    await setting("lead_outreach_daily_max", 1);
    expect(await sendAll()).toHaveLength(1);
    expect(await sendAll()).toHaveLength(0);
    await setting("lead_outreach_daily_max", 40);
    await setting("collab_resend_daily_limit", 32); // 32 - 30 reserve - 1 already sent today leaves room for 1
    expect((await db.rpc("outreach_room")).room).toBe(1);
    await setting("collab_resend_daily_limit", 100);
  });

  it("checks each lead again just before sending", async () => {
    await db.rpc("admin_suppress", { p_actor: owner, p_email: "c@mak.ac.ug", p_reason: "requested", p_note: null });
    const sent = await sendAll();
    expect(sent.map((r: any) => r.email)).toEqual(["b@mak.ac.ug"]); // a@ went in the previous run; c@ is skipped below
    expect(await recipient("c@mak.ac.ug")).toMatchObject({ status: "skipped", skip_reason: "unsubscribed" });
    const quota = await db.rpc("collab_email_quota");
    expect(Number(quota.day_used)).toBe(2);
  });

  it("queues each follow-up a week later, and stops it after a reply, a bounce or an unsubscribe", async () => {
    const fa = await recipient("a@mak.ac.ug", "follow_up"); const fb = await recipient("b@mak.ac.ug", "follow_up");
    expect(fa.status).toBe("queued");
    expect(new Date(fa.due_at).getTime() - Date.now()).toBeGreaterThan(6.9 * 86400_000);
    expect(await sendAll()).toHaveLength(0); // not due yet

    await db.rpc("support_ingest", { p_msg: { from_email: "A@mak.ac.ug", subject: "Re: Your paper", body: "Tell me more", mailbox: "support@toprot.org", message_id: "<m1@x>" } });
    expect(await recipient("a@mak.ac.ug", "follow_up")).toMatchObject({ status: "skipped", skip_reason: "replied" });
    expect((await recipient("a@mak.ac.ug")).replied_at).not.toBeNull();

    const first = await recipient("b@mak.ac.ug");
    expect(await db.rpc("outreach_provider_event", { p_provider_id: first.provider_id, p_type: "bounced", p_permanent: false })).toBe(true);
    expect((await recipient("b@mak.ac.ug", "follow_up")).status).toBe("queued"); // a temporary bounce changes nothing
    await db.rpc("outreach_provider_event", { p_provider_id: first.provider_id, p_type: "bounced", p_permanent: true });
    expect((await recipient("b@mak.ac.ug", "follow_up"))).toMatchObject({ id: fb.id, status: "skipped", skip_reason: "bounced" });
    expect((await db.pool.query("select reason from public.email_suppressions where email = 'b@mak.ac.ug'")).rows[0].reason).toBe("bounced");
    expect(await db.rpc("outreach_provider_event", { p_provider_id: "re_unknown", p_type: "complained" })).toBe(false);
  });

  it("unsubscribes for good through the link in the email", async () => {
    const id = await db.rpc("admin_outreach_campaign_create", { p_actor: owner, p_name: "Kenya", p_country: "KE", p_follow_up: true });
    await db.rpc("admin_outreach_campaign_start", { p_actor: owner, p_id: id, p_expected: 1 });
    await sendAll();
    const r = await recipient("k@uon.ac.ke");
    expect(await db.rpc("email_unsubscribe_info", { p_token: r.token })).toEqual({ email: "k@uon.ac.ke", kind: "outreach", unsubscribed: false });
    expect(await db.rpc("email_unsubscribe", { p_token: r.token })).toEqual({ email: "k@uon.ac.ke", unsubscribed: true, kind: "outreach" });
    expect(await db.rpc("email_unsubscribe_info", { p_token: r.token })).toMatchObject({ unsubscribed: true });
    expect(await recipient("k@uon.ac.ke", "follow_up")).toMatchObject({ status: "skipped", skip_reason: "unsubscribed" });
    expect((await db.pool.query("select reason from public.email_suppressions where email = 'k@uon.ac.ke'")).rows[0].reason).toBe("unsubscribed");
  });
});

describe("pause and cancel", () => {
  it("pauses, resumes and cancels, skipping everyone still waiting", async () => {
    await ready("p@mak.ac.ug");
    const id = await db.rpc("admin_outreach_campaign_create", { p_actor: owner, p_name: "Pause test", p_country: null, p_follow_up: true });
    await db.rpc("admin_outreach_campaign_start", { p_actor: owner, p_id: id, p_expected: 1 });
    await db.rpc("admin_outreach_campaign_set", { p_actor: owner, p_id: id, p_action: "pause" });
    expect(await sendAll()).toHaveLength(0);
    await db.rpcFails("admin_outreach_campaign_set", { p_actor: owner, p_id: id, p_action: "pause" }, "campaign_state");
    await db.rpc("admin_outreach_campaign_set", { p_actor: owner, p_id: id, p_action: "resume" });
    expect(await db.rpc("admin_outreach_campaign_set", { p_actor: owner, p_id: id, p_action: "cancel" })).toMatchObject({ first_queued: 0, skipped: 1 });
    expect(await sendAll()).toHaveLength(0);
    const audit = (await db.pool.query("select action from public.admin_audit_log where target_id = $1 order by id", [id])).rows.map((r) => r.action);
    expect(audit).toEqual(["leads.campaign_create", "leads.campaign_start", "leads.campaign_pause", "leads.campaign_resume", "leads.campaign_cancel"]);
  });

  it("keeps browser roles out", async () => {
    await expect(db.asRole("authenticated", owner, "select * from public.outreach_recipients")).rejects.toThrow(/permission denied/);
    await expect(db.asRole("anon", null, "select public.outreach_claim(10)")).rejects.toThrow(/permission denied/);
    await expect(db.asRole("anon", null, "select public.outreach_provider_event('x', 'bounced', true)")).rejects.toThrow(/permission denied/);
  });
});
