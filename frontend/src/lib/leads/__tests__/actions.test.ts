/* eslint-disable @typescript-eslint/no-explicit-any -- arguments recorded from the stand-in database calls are read field by field */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The lead server actions, with the administrator check and the database stood in.
const w = vi.hoisted(() => ({ session: null as null | { userId: string; role: string; db: any }, rpc: [] as { fn: string; args: any }[], replies: {} as Record<string, any> }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const session = () => { if (!w.session) throw Object.assign(new Error("404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }); return w.session; };
  return {
    ...actual,
    requireAdmin: async () => session(),
    requireAdminWrite: async () => { const s = session(); if (s.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s; },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.rpc.push({ fn, args }); return w.replies[fn] ?? { ok: true }; },
  };
});

import { addFactAction, countryRuleAction, importAction, saveSourceAction } from "@/app/admin/leads/actions";

const SRC = "11111111-2222-4333-8444-555555555555";
const LEAD = "66666666-7777-4888-8999-000000000000";
const form = (o: Record<string, string | string[]>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };

beforeEach(() => {
  w.session = { userId: "admin1", role: "admin", db: {} }; w.rpc = [];
  w.replies = {
    admin_lead_sources: [{ id: SRC, name: "Form", kind: "form", default_basis: "consent" }],
    admin_leads_import: { inserted: 1, duplicates: 0, suppressed: 0, existing_users: 0, invalid: 0 },
    admin_lead: { lead: { id: LEAD, email: "a@uni.ac.ug", position: "phd_candidate", verification_status: "unverified" }, source: { kind: "form" }, facts: [{ kind: "verified", category: "publication", text: "P" }] },
  };
});

describe("lead actions", () => {
  it("refuses read-only administrators", async () => {
    w.session!.role = "viewer";
    const r = await importAction(undefined, form({ source: SRC, lawful: "on", csv: "email\na@uni.ac.ug" }));
    expect(r).toEqual({ ok: false, error: expect.stringContaining("read-only") });
    expect(w.rpc).toEqual([]);
  });

  it("imports only after the lawful-source confirmation, with scored rows and the skipped office address counted", async () => {
    expect(await importAction(undefined, form({ source: SRC, csv: "email\na@uni.ac.ug" }))).toMatchObject({ ok: false });
    const r = await importAction(undefined, form({ source: SRC, lawful: "on", csv: "email,position\na@uni.ac.ug,PhD student\ninfo@uni.ac.ug,\n" }));
    expect(r).toEqual({ ok: true, message: expect.stringContaining("1 office or role addresses") });
    const call = w.rpc.find((c) => c.fn === "admin_leads_import")!;
    expect(call.args.p_source).toBe(SRC);
    expect(call.args.p_rows).toHaveLength(1);
    expect(call.args.p_rows[0]).toMatchObject({ email: "a@uni.ac.ug", position: "phd_candidate", lawful_basis: "consent" });
    expect(call.args.p_rows[0].score).toBeGreaterThan(0);
  });

  it("needs terms for a source, and a link for a verified fact", async () => {
    expect(await saveSourceAction(undefined, form({ name: "X", kind: "csv", default_basis: "consent", terms_note: "" }))).toMatchObject({ ok: false });
    expect(await addFactAction(undefined, form({ lead: LEAD, kind: "verified", category: "publication", text: "Paper", source_url: "" }))).toMatchObject({ ok: false });
    expect(w.rpc).toEqual([]);
  });

  it("rescores a lead after a fact is added", async () => {
    const r = await addFactAction(undefined, form({ lead: LEAD, kind: "reported", category: "project", text: "Trial", source_url: "" }));
    expect(r.ok).toBe(true);
    expect(w.rpc.map((c) => c.fn)).toEqual(["admin_lead_fact_add", "admin_lead", "admin_lead_rescore"]);
  });

  it("sends only known legal bases for a country rule", async () => {
    await countryRuleAction(undefined, form({ country: "gb", bases: ["consent", "bought_list"], note: "" }));
    expect(w.rpc[0]).toMatchObject({ fn: "admin_lead_country_rule_set", args: { p_country: "GB", p_bases: ["consent"] } });
  });
});
