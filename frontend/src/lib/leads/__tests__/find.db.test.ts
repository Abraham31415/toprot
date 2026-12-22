import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { candidatesFrom, rowFrom } from "../find";

let db: AdminDb;
let owner: string;
let viewer: string;

beforeAll(async () => {
  db = await AdminDb.create();
  owner = await db.admin("owner");
  viewer = await db.admin("viewer");
}, 120_000);
afterAll(async () => { await db.close(); });

describe("find leads in the database", () => {
  it("starts a search only for a writing administrator, within the hourly limit", async () => {
    const args = { p_country: "CA", p_topic: "glaucoma", p_mode: "preview" };
    await db.rpcFails("admin_lead_find_start", { p_actor: viewer, ...args }, "read_only_admin");
    await db.rpcFails("admin_lead_find_start", { p_actor: owner, ...args, p_country: "ca" }, "invalid_value");
    const s = await db.rpc("admin_lead_find_start", { p_actor: owner, ...args });
    expect(s).toMatchObject({ max_papers: 1000, max_rows: 2000 });
    expect((await db.pool.query("select kind, default_basis from public.lead_sources where id = $1", [s.source])).rows[0]).toEqual({ kind: "api", default_basis: "legitimate_interest" });
    expect((await db.pool.query("select details from public.admin_audit_log where action = 'leads.find'")).rows[0].details).toEqual({ country: "CA", topic: "glaucoma", mode: "preview" });
    await db.pool.query("update public.billing_settings set value_num = 1 where key = 'lead_find_runs_per_hour'");
    await db.rpcFails("admin_lead_find_start", { p_actor: owner, ...args }, "rate_limited");
  });

  it("says which addresses are already known, and imports a found author with the paper as a verified fact", async () => {
    await db.user("known@x.edu");
    await db.rpc("admin_suppress", { p_actor: owner, p_email: "gone@x.edu", p_reason: "manual", p_note: null });
    const k = await db.rpc("admin_leads_known", { p_actor: viewer, p_emails: ["KNOWN@x.edu", "gone@x.edu", "new@x.edu"] });
    expect(k).toEqual({ leads: [], suppressed: ["gone@x.edu"], users: ["known@x.edu"] });

    const source = (await db.pool.query("select id from public.lead_sources where name = 'Europe PMC authors'")).rows[0].id;
    const c = candidatesFrom([{ doi: "10.1000/x", title: "Glaucoma care", pubYear: "2025", authorList: { author: [{ fullName: "Jane Doe",
      authorAffiliationDetailsList: { authorAffiliation: [{ affiliation: "University of Toronto, Canada. jane@utoronto.ca" }] } }] } }], "CA");
    const r = await db.rpc("admin_leads_import", { p_actor: owner, p_source: source, p_rows: c.map((x) => rowFrom(x, "2026-12-22")) });
    expect(r).toMatchObject({ inserted: 1 });
    const lead = (await db.pool.query("select id, lawful_basis, country, basis_evidence from public.leads where email = 'jane@utoronto.ca'")).rows[0];
    expect(lead).toMatchObject({ lawful_basis: "legitimate_interest", country: "CA", basis_evidence: expect.stringContaining("https://doi.org/10.1000/x") });
    expect((await db.pool.query("select kind, source_url from public.lead_facts where lead_id = $1", [lead.id])).rows).toEqual([{ kind: "verified", source_url: "https://doi.org/10.1000/x" }]);
    expect((await db.rpc("admin_leads_known", { p_actor: owner, p_emails: ["jane@utoronto.ca"] })).leads).toEqual(["jane@utoronto.ca"]);
  });
});
