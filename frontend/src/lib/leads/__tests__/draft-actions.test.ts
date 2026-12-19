/* eslint-disable @typescript-eslint/no-explicit-any -- arguments recorded from the stand-in calls are read field by field */
import { beforeEach, describe, expect, it, vi } from "vitest";

// The draft actions, with the administrator check, the database and the AI credit system stood in.
const w = vi.hoisted(() => ({ role: "admin", rpc: [] as { fn: string; args: any }[], replies: {} as Record<string, any>, ai: null as any, aiCalls: [] as any[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
vi.mock("@/lib/admin/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin/auth")>("@/lib/admin/auth");
  const s = () => ({ userId: "admin1", role: w.role, db: {} });
  return {
    ...actual,
    requireAdmin: async () => s(),
    requireAdminWrite: async () => { if (w.role === "viewer") throw new actual.AdminActionError("Your administrator role is read-only, so you cannot make changes."); return s(); },
    requestIp: async () => "203.0.113.9",
    adminRpc: async (_s: unknown, fn: string, args: any) => { w.rpc.push({ fn, args }); return w.replies[fn] ?? null; },
  };
});
vi.mock("@/lib/ai", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai")>("@/lib/ai");
  return { ...actual, runAiOperation: async (opts: any) => { w.aiCalls.push(opts); return w.ai; } };
});

import { decideDraftAction, editDraftAction, writeDraftAction } from "@/app/admin/leads/drafts/actions";

const LEAD = "11111111-2222-4333-8444-555555555555";
const DRAFT = "66666666-7777-4888-8999-000000000000";
const ctx = { id: LEAD, full_name: "Jane Doe", position: "phd_candidate", institution: "Makerere University", discipline: null, country: "UG", score: 80, rejected_drafts: 0, block: null,
  facts: [{ id: "f1", category: "publication", text: "Paper (2025)", source_url: "https://doi.org/10.1/a" }] };
const value = { subject: "Your paper", body: "Dear Jane, your 2025 paper. Try {link}.\n\nBest regards,", follow_up_subject: "Again", follow_up_body: "Hello again {link}", facts_used: ["f1"] };
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeEach(() => {
  w.role = "admin"; w.rpc = []; w.aiCalls = []; w.replies = { admin_lead_draft_context: ctx };
  w.ai = { ok: true, value, model: "claude-haiku-5-5", chargedCredits: 1, eventId: "e1" };
  process.env.ANTHROPIC_API_KEY = "test";
});

describe("draft actions", () => {
  it("writes through the AI credit system and saves the draft with the facts it cites", async () => {
    const r = await writeDraftAction(undefined, form({ lead: LEAD }));
    expect(r.ok).toBe(true);
    expect(w.aiCalls[0]).toMatchObject({ userId: "admin1", feature: "lead_outreach_draft" });
    expect(w.aiCalls[0].idempotencyKey).toMatch(/^lead-draft-11111111-2222-4333-8444-555555555555-0-[0-9a-f]{24}$/);
    const save = w.rpc.find((c) => c.fn === "admin_lead_draft_save")!.args;
    expect(save).toMatchObject({ p_lead: LEAD, p_subject: "Your paper", p_facts_used: ["f1"], p_model: "claude-haiku-5-5", p_event: "e1" });
  });

  it("does not save a draft that cites a fact it was not given, and does not call Claude for a blocked lead", async () => {
    w.ai = { ...w.ai, value: { ...value, facts_used: ["f9"] } };
    expect(await writeDraftAction(undefined, form({ lead: LEAD }))).toMatchObject({ ok: false });
    expect(w.rpc.some((c) => c.fn === "admin_lead_draft_save")).toBe(false);
    w.replies.admin_lead_draft_context = { ...ctx, block: "too_few_facts" }; w.aiCalls = [];
    expect(await writeDraftAction(undefined, form({ lead: LEAD }))).toEqual({ ok: false, error: expect.stringContaining("verified fact") });
    expect(w.aiCalls).toEqual([]);
  });

  it("passes on the credit system's refusal", async () => {
    w.ai = { ok: false, code: "insufficient_credits", message: "You don't have enough AI credits for this." };
    expect(await writeDraftAction(undefined, form({ lead: LEAD }))).toEqual({ ok: false, error: "You don't have enough AI credits for this." });
  });

  it("refuses read-only administrators, edits that drop {link}, and approval without the check", async () => {
    w.role = "viewer";
    expect(await writeDraftAction(undefined, form({ lead: LEAD }))).toMatchObject({ ok: false });
    expect(w.aiCalls).toEqual([]);
    w.role = "admin";
    expect(await editDraftAction(undefined, form({ draft: DRAFT, subject: "S", body: "no link", follow_up_subject: "F", follow_up_body: "{link}" }))).toMatchObject({ ok: false });
    expect(await decideDraftAction(undefined, form({ draft: DRAFT, decision: "approve" }))).toMatchObject({ ok: false });
    expect(w.rpc).toEqual([]);
    expect(await decideDraftAction(undefined, form({ draft: DRAFT, decision: "approve", checked: "on" }))).toMatchObject({ ok: true });
    expect(w.rpc[0]).toMatchObject({ fn: "admin_lead_draft_decide", args: { p_draft: DRAFT, p_decision: "approve" } });
  });
});
