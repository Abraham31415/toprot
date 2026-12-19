/* eslint-disable @typescript-eslint/no-explicit-any -- arguments recorded from the stand-in calls are read field by field */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The check actions, with the administrator check, the database, DNS, ZeroBounce and OpenAlex stood in.
const w = vi.hoisted(() => ({ role: "admin", rpc: [] as { fn: string; args: any }[], replies: {} as Record<string, any>, zbCalls: [] as string[][], domain: {} as Record<string, boolean | null> }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const s = () => ({ userId: "admin1", role: w.role, db: {} });
  return {
    ...actual,
    requireAdmin: async () => s(),
    requireAdminWrite: async () => { if (w.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s(); },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.rpc.push({ fn, args }); return typeof w.replies[fn] === "function" ? w.replies[fn](args) : w.replies[fn] ?? {}; },
  };
});
vi.mock("@/lib/leads/checks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leads/checks")>("@/lib/leads/checks");
  return {
    ...actual,
    checkDomain: async (email: string) => ({ ok: w.domain[email] ?? null, detail: "d" }),
    zeroBounceBatch: async (emails: string[]) => { w.zbCalls.push(emails); return { status: "ok", results: emails.map((e) => ({ email: e, status: "valid", detail: "ZeroBounce: valid" })) }; },
  };
});
vi.mock("@/lib/leads/openalex", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leads/openalex")>("@/lib/leads/openalex");
  const jane = { id: "A5000000001", name: "Jane Doe", orcid: "0000-0002-1825-0097", works: 14, institutions: [] };
  return {
    ...actual,
    authorByOrcid: async (o: string) => ({ status: "ok", value: o === "0000-0002-1825-0097" ? jane : null }),
    authorById: async (id: string) => ({ status: "ok", value: id === jane.id ? jane : null }),
    recentWorks: async () => ({ status: "ok", value: [{ title: "Paper", year: 2025, url: "https://doi.org/10.1/a" }] }),
  };
});

import { domainChecksAction, mailboxChecksAction, openAlexConfirmAction, orcidMatchAction } from "@/app/admin/leads/checks/actions";

const L1 = "11111111-2222-4333-8444-555555555555";
const L2 = "66666666-7777-4888-8999-000000000000";
const lead = (id: string, email: string, over: any = {}) => ({ id, email, full_name: "Jane Doe", institution: "Makerere University", country: "UG", position: "phd_candidate",
  discipline: null, research_interests: null, profile_url: null, source_ref: null, verification_status: "unverified", source_kind: "form", facts: [], ...over });
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeEach(() => { w.role = "admin"; w.rpc = []; w.zbCalls = []; w.domain = {}; w.replies = {}; delete process.env.ZEROBOUNCE_API_KEY; });

describe("check actions", () => {
  it("records domain results, rescoring a failed domain as invalid and leaving failed lookups for later", async () => {
    w.replies.admin_leads_to_check = [lead(L1, "a@ok.org"), lead(L2, "b@gone.org"), lead("99999999-2222-4333-8444-555555555555", "c@slow.org")];
    w.domain = { "a@ok.org": true, "b@gone.org": false };
    w.replies.admin_lead_domain_results = { accepts_mail: 1, no_mail: 1 };
    const r = await domainChecksAction(undefined);
    expect(r).toEqual({ ok: true, message: expect.stringContaining("1 lookups failed") });
    const sent = w.rpc.find((c) => c.fn === "admin_lead_domain_results")!.args.p_results;
    expect(sent.map((x: any) => [x.id, x.ok])).toEqual([[L1, true], [L2, false]]);
    expect(sent[0].score).toBeGreaterThan(0);
  });

  it("spends ZeroBounce credits only with the confirmation and a key, and only on the leads the database chose", async () => {
    expect(await mailboxChecksAction(undefined, form({}))).toMatchObject({ ok: false });
    expect(await mailboxChecksAction(undefined, form({ spend: "on" }))).toEqual({ ok: false, error: expect.stringContaining("ZEROBOUNCE_API_KEY") });
    expect(w.zbCalls).toEqual([]);
    process.env.ZEROBOUNCE_API_KEY = "k";
    w.replies.admin_leads_to_check = (args: any) => (args.p_kind === "mailbox" ? [lead(L1, "a@ok.org")] : []);
    w.replies.admin_lead_mailbox_results = { valid: 1 };
    expect(await mailboxChecksAction(undefined, form({ spend: "on" }))).toEqual({ ok: true, message: "Checked 1 addresses: 1 valid." });
    expect(w.zbCalls).toEqual([["a@ok.org"]]);
    const sent = w.rpc.find((c) => c.fn === "admin_lead_mailbox_results")!.args.p_results[0];
    expect(sent).toMatchObject({ id: L1, status: "valid" });
    w.role = "viewer"; w.zbCalls = [];
    expect(await mailboxChecksAction(undefined, form({ spend: "on" }))).toMatchObject({ ok: false });
    expect(w.zbCalls).toEqual([]);
  });

  it("links by ORCID only when the record has the same ORCID", async () => {
    w.replies.admin_leads_to_check = [lead(L1, "a@ok.org", { profile_url: "https://orcid.org/0000-0002-1825-0097" }), lead(L2, "b@ok.org", { profile_url: "https://orcid.org/0000-0001-0000-0000" })];
    w.replies.admin_lead_openalex_apply = 1;
    const r = await orcidMatchAction(undefined);
    expect(r).toEqual({ ok: true, message: expect.stringContaining("1 matched by ORCID") });
    const apply = w.rpc.find((c) => c.fn === "admin_lead_openalex_apply")!.args;
    expect(apply).toMatchObject({ p_lead: L1, p_openalex_id: "A5000000001", p_how: "orcid", p_facts: [{ category: "publication", text: "Paper (2025)", source_url: "https://doi.org/10.1/a" }] });
    expect(w.rpc.find((c) => c.fn === "admin_lead_openalex_none")!.args.p_id).toBe(L2);
  });

  it("needs the administrator to confirm a name match is the same person", async () => {
    w.replies.admin_lead = { lead: lead(L1, "a@ok.org"), source: { kind: "form" }, facts: [] };
    w.replies.admin_lead_openalex_apply = 1;
    expect(await openAlexConfirmAction(undefined, form({ lead: L1, author: "A5000000001" }))).toMatchObject({ ok: false });
    expect(w.rpc.some((c) => c.fn === "admin_lead_openalex_apply")).toBe(false);
    expect(await openAlexConfirmAction(undefined, form({ lead: L1, author: "A5000000001", same: "on" }))).toMatchObject({ ok: true });
    expect(w.rpc.find((c) => c.fn === "admin_lead_openalex_apply")!.args.p_how).toBe("confirmed");
  });
});
