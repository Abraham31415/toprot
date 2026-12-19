"use server";

import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { AdminActionError, adminRpc, requestIp, requireAdminWrite, runAdminAction, type ActionResult, type AdminSession } from "@/lib/admin/auth";
import { runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { DraftSchema, checkDraft, factsHash, systemPrompt, userContent, type DraftContext } from "@/lib/leads/draft";

// Lead engine, stage 3: Claude drafts, and an administrator edits, approves or rejects them. Nothing here sends email. Every action
// re-checks the administrator and refuses read-only roles; the database decides which leads may get a draft, keeps one current draft
// per lead (so the same lead is not paid for twice) and writes the audit log. Drafts are charged to the administrator's AI credits
// through the normal credit system, with its budget guard.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (x: number) => x.toLocaleString("en-GB");
const BLOCKS: Record<string, string> = {
  not_contactable: "This lead cannot be contacted yet (see its status), so no draft was written.",
  score_too_low: "This lead scores below the minimum for a draft.",
  too_few_facts: "This lead has too few verified facts for a personal draft. Link it to OpenAlex or add a verified fact first.",
  has_draft: "This lead already has a draft. Reject it to write a new one.",
};

type Ctx = DraftContext & { rejected_drafts: number; block?: string | null };

/** Asks Claude for one lead's draft and saves it if it passes the checks. Returns a sentence for the administrator. */
async function writeOne(s: AdminSession, c: Ctx, client: Anthropic): Promise<{ ok: boolean; message: string }> {
  const hash = factsHash(c);
  const system = systemPrompt();
  const user = userContent(c);
  const outcome = await runAiOperation({
    db: s.db, userId: s.userId, feature: "lead_outreach_draft",
    idempotencyKey: `lead-draft-${c.id}-${c.rejected_drafts}-${hash.slice(0, 24)}`,
    inputChars: system.length + user.length, untrustedText: user,
    call: async ({ model, maxOutputTokens, signal }) => callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: DraftSchema, effort: "low", signal }),
  });
  if (!outcome.ok) return { ok: false, message: outcome.message };
  const d = outcome.value;
  const check = checkDraft(d, c);
  if (check.errors.length) return { ok: false, message: `Claude's draft was not saved because it ${check.errors[0]}. Try again.` };
  await adminRpc(s, "admin_lead_draft_save", {
    p_lead: c.id, p_facts_hash: hash, p_subject: d.subject, p_body: d.body, p_follow_up_subject: d.follow_up_subject, p_follow_up_body: d.follow_up_body,
    p_facts_used: [...new Set(d.facts_used)], p_warnings: check.warnings, p_model: outcome.model, p_event: outcome.eventId, p_ip: await requestIp(),
  });
  return { ok: true, message: check.warnings.length ? `Draft written. Check it: ${check.warnings.join(" ")}` : "Draft written. Review it before approving." };
}

function aiReady() {
  if (!process.env.ANTHROPIC_API_KEY) throw new AdminActionError("Claude is not set up: ANTHROPIC_API_KEY is missing in Vercel.");
}

export async function writeDraftAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    aiReady();
    const leadId = String(f.get("lead") ?? "");
    if (!UUID.test(leadId)) throw new AdminActionError("That lead does not exist.");
    const c = await adminRpc<Ctx | null>(s, "admin_lead_draft_context", { p_lead: leadId });
    if (!c) throw new AdminActionError("That lead does not exist.");
    if (c.block) throw new AdminActionError(BLOCKS[c.block] ?? "This lead cannot have a draft now.");
    const r = await writeOne(s, c, new Anthropic());
    revalidatePath(`/admin/leads/${leadId}`); revalidatePath("/admin/leads/drafts");
    if (!r.ok) throw new AdminActionError(r.message);
    return r.message;
  });
}

export async function writeDraftsAction(prev: ActionResult | undefined): Promise<ActionResult> {
  void prev; // useActionState passes the last result; this action does not need it.
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    aiReady();
    const list = await adminRpc<Ctx[]>(s, "admin_leads_to_draft", { p_limit: 5 });
    if (list.length === 0) return "No lead is ready for a draft. A lead needs to be contactable, score 60 or more and have a verified fact.";
    const client = new Anthropic();
    let ok = 0; let firstError: string | null = null;
    for (const c of list) {
      const r = await writeOne(s, c, client);
      if (r.ok) ok++; else if (!firstError) firstError = r.message;
      if (!r.ok && /credit|budget|capacity|switched off|plan/i.test(r.message)) break; // the next calls would fail the same way
    }
    revalidatePath("/admin/leads/drafts");
    return `${n(ok)} of ${n(list.length)} drafts written.${firstError ? ` ${firstError}` : ""}`;
  });
}

export async function editDraftAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const draft = String(f.get("draft") ?? ""); const lead = String(f.get("lead") ?? "");
    if (!UUID.test(draft)) throw new AdminActionError("That draft does not exist.");
    const v = (k: string) => String(f.get(k) ?? "").replace(/\r\n/g, "\n").trim();
    const fields = { subject: v("subject"), body: v("body"), follow_up_subject: v("follow_up_subject"), follow_up_body: v("follow_up_body") };
    if (!fields.subject || !fields.follow_up_subject || fields.subject.length > 200 || fields.follow_up_subject.length > 200) throw new AdminActionError("Each subject needs 1 to 200 characters.");
    if (!fields.body || !fields.follow_up_body || fields.body.length > 5000 || fields.follow_up_body.length > 5000) throw new AdminActionError("Each email needs 1 to 5,000 characters.");
    for (const [label, s2] of [["first email", fields.body], ["follow-up", fields.follow_up_body]] as const) {
      if ((s2.match(/\{link\}/g) ?? []).length !== 1) throw new AdminActionError(`Keep {link} exactly once in the ${label}; it becomes the personal link when the email is sent.`);
    }
    await adminRpc(s, "admin_lead_draft_edit", { p_draft: draft, p_subject: fields.subject, p_body: fields.body, p_follow_up_subject: fields.follow_up_subject, p_follow_up_body: fields.follow_up_body, p_ip: await requestIp() });
    if (UUID.test(lead)) revalidatePath(`/admin/leads/${lead}`);
    revalidatePath("/admin/leads/drafts");
    return "Saved. An edited draft needs approving again.";
  });
}

export async function decideDraftAction(_prev: ActionResult | undefined, f: FormData): Promise<ActionResult> {
  return runAdminAction(async () => {
    const s = await requireAdminWrite();
    const draft = String(f.get("draft") ?? ""); const lead = String(f.get("lead") ?? ""); const decision = String(f.get("decision") ?? "");
    if (!UUID.test(draft)) throw new AdminActionError("That draft does not exist.");
    if (decision !== "approve" && decision !== "reject") throw new AdminActionError("Choose approve or reject.");
    if (decision === "approve" && f.get("checked") !== "on") throw new AdminActionError("Confirm that you checked every statement against the facts.");
    await adminRpc(s, "admin_lead_draft_decide", { p_draft: draft, p_decision: decision, p_reason: String(f.get("reason") ?? "").slice(0, 500) || null, p_ip: await requestIp() });
    if (UUID.test(lead)) revalidatePath(`/admin/leads/${lead}`);
    revalidatePath("/admin/leads/drafts");
    return decision === "approve" ? "Approved. It can go into a campaign once sending is added." : "Rejected. You can ask for a new draft.";
  });
}
