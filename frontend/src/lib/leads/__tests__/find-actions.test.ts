/* eslint-disable @typescript-eslint/no-explicit-any -- arguments recorded from the stand-in calls are read field by field */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Find leads action, with the administrator check, the database and Europe PMC stood in.
const w = vi.hoisted(() => ({ role: "admin", rpc: [] as { fn: string; args: any }[], replies: {} as Record<string, any>, searches: [] as any[], fail: false }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const s = () => ({ userId: "admin1", role: w.role, db: {} });
  return {
    ...actual,
    requireAdminWrite: async () => { if (w.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s(); },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.rpc.push({ fn, args }); return typeof w.replies[fn] === "function" ? w.replies[fn](args) : w.replies[fn] ?? {}; },
  };
});
vi.mock("@/lib/leads/find", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leads/find")>("@/lib/leads/find");
  const c = (email: string) => ({ email, full_name: "Jane Doe", institution: "University of Toronto, Canada", country: "CA", orcid: null,
    papers: [{ title: "Glaucoma in clinics", journal: "Eye", year: "2025", url: "https://doi.org/10.1000/a" }] });
  return {
    ...actual,
    searchEuropePmc: async (p: any) => { w.searches.push(p); if (w.fail) throw new Error("europepmc_503"); return { papers: 120, hits: 400, candidates: [c("a@utoronto.ca"), c("b@utoronto.ca"), c("c@utoronto.ca")] }; },
  };
});

import { findAction } from "@/app/admin/leads/find/actions";

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const year = new Date().getUTCFullYear();
const base = { country: "ca", topic: "glaucoma", since: String(year - 1), max: "200" };

beforeEach(() => {
  w.role = "admin"; w.rpc = []; w.searches = []; w.fail = false;
  w.replies = {
    admin_lead_find_start: { source: "src1", max_papers: 1000, max_rows: 2000 },
    admin_lead_country_rules: [{ country: "CA", allowed_bases: ["consent", "legitimate_interest"] }, { country: "UG", allowed_bases: ["consent"] }],
    admin_leads_known: { leads: ["b@utoronto.ca"], suppressed: [], users: [] },
    admin_leads_import: { inserted: 2, duplicates: 1, suppressed: 0, existing_users: 0, invalid: 0 },
  };
});

describe("findAction", () => {
  it("previews without importing, counting addresses already known", async () => {
    const r: any = await findAction(undefined, form({ ...base, mode: "preview" }));
    expect(r).toMatchObject({ ok: true, params: { country: "CA", topic: "glaucoma", since: year - 1, max: 200 }, preview: { papers: 120, found: 3, new: 2, known: 1 } });
    expect(r.preview.sample).toHaveLength(2);
    expect(w.searches[0]).toEqual({ country: "CA", topic: "glaucoma", sinceYear: year - 1, maxPapers: 200 });
    expect(w.rpc.map((c) => c.fn)).not.toContain("admin_leads_import");
  });

  it("imports after confirmation, searching again on the server, with legitimate interest and the paper as a verified fact", async () => {
    expect(await findAction(undefined, form({ ...base, mode: "import" }))).toMatchObject({ ok: false, error: expect.stringContaining("Confirm") });
    const r = await findAction(undefined, form({ ...base, mode: "import", confirm: "on" }));
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("2 added, 1 already in the list") });
    const imp = w.rpc.find((c) => c.fn === "admin_leads_import")!.args;
    expect(imp.p_source).toBe("src1");
    expect(imp.p_rows).toHaveLength(3);
    expect(imp.p_rows[0]).toMatchObject({ lawful_basis: "legitimate_interest", country: "CA", facts: [{ kind: "verified", source_url: "https://doi.org/10.1000/a" }] });
  });

  it("refuses a country whose rule needs consent, bad choices, read-only administrators and a failed search", async () => {
    expect(await findAction(undefined, form({ ...base, country: "UG" }))).toMatchObject({ ok: false, error: expect.stringContaining("does not allow outreach without consent") });
    expect(await findAction(undefined, form({ ...base, country: "KE" }))).toMatchObject({ ok: false });
    expect(await findAction(undefined, form({ ...base, topic: "!!" }))).toMatchObject({ ok: false, error: expect.stringContaining("topic") });
    expect(await findAction(undefined, form({ ...base, max: "5000" }))).toMatchObject({ ok: false });
    w.replies.admin_lead_find_start = { source: "src1", max_papers: 100, max_rows: 2000 };
    await findAction(undefined, form({ ...base, max: "1000" }));
    expect(w.searches.at(-1).maxPapers).toBe(100); // the database limit wins
    w.searches = [];
    expect(await findAction(undefined, form({ ...base, since: "1990" }))).toMatchObject({ ok: false });
    expect(w.searches).toEqual([]);
    w.fail = true;
    expect(await findAction(undefined, form({ ...base, mode: "import", confirm: "on" }))).toMatchObject({ ok: false, error: expect.stringContaining("Europe PMC did not answer") });
    w.role = "viewer";
    expect(await findAction(undefined, form(base))).toMatchObject({ ok: false, error: expect.stringContaining("read-only") });
    expect(w.rpc.map((c) => c.fn)).not.toContain("admin_leads_import");
  });
});
