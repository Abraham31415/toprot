import { createHash } from "node:crypto";
import { broadcastHeaders, broadcastSender } from "@/lib/broadcast/compose";
import { sendEmailBatch, type EmailMessage } from "@/lib/email/send";
import { SITE_URL } from "@/lib/site";
import { renderLifecycle, type LifecycleKind } from "./render";
import { lifecycleSender } from "./sender";

// Sends the automatic emails that are due. The database decides who gets which email and how many may go today (lifecycle_claim);
// this builds each person's email, hands batches to Resend and records the answer (lifecycle_finish). Runs once a day from the
// scheduled job, right after someone finishes onboarding or pays (for that one person), and from "Send due emails now" in the console.

type Db = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Send = { id: string; key: string; email: string; name: string | null; vars: Record<string, unknown>; token: string; kind: LifecycleKind; subject: string; body: string };
type Claimed = { sends: Send[]; globals: Record<string, unknown> };
type Outcome = { id: string; status: "sent" | "failed" | "retry"; provider_id?: string | null; error?: string | null };

export type LifecycleResult = { claimed: number; sent: number; failed: number; retry: number; notConfigured: boolean; byEmail: Record<string, number> };

const CHUNK = 50;

/** What a run needs before any automatic email can go, for logs and the scheduled-job record. */
export const NOT_CONFIGURED = "Sending is not set up: add SUPPORT_FROM_EMAIL or BROADCAST_FROM_EMAIL, and RESEND_API_KEY, in Vercel and redeploy.";

export async function dispatchLifecycle(
  db: Db,
  deps: { send?: typeof sendEmailBatch; env?: Record<string, string | undefined>; site?: string } = {},
  opts: { user?: string; limit?: number } = {},
): Promise<LifecycleResult> {
  const env = deps.env ?? process.env;
  const site = deps.site ?? SITE_URL;
  const out: LifecycleResult = { claimed: 0, sent: 0, failed: 0, retry: 0, notConfigured: false, byEmail: {} };
  const sender = broadcastSender(env);
  if (!sender || !env.RESEND_API_KEY) return { ...out, notConfigured: true };

  const { data, error } = await db.rpc("lifecycle_claim", { p_limit: opts.limit ?? 50, p_user: opts.user ?? null });
  if (error) throw new Error(`lifecycle_claim failed: ${error.message.slice(0, 160)}`);
  const claimed = data as Claimed;
  out.claimed = claimed.sends.length;

  for (let i = 0; i < claimed.sends.length; i += CHUNK) {
    const chunk = claimed.sends.slice(i, i + CHUNK);
    const msgs: EmailMessage[] = chunk.map((s) => {
      const r = renderLifecycle({ subject: s.subject, body: s.body, kind: s.kind, name: s.name, token: s.token, vars: s.vars, globals: claimed.globals }, site);
      const from = lifecycleSender(s.key, env) ?? sender;
      return {
        from: from.from, ...(from.replyTo ? { replyTo: from.replyTo } : {}), to: s.email, subject: r.subject, text: r.text,
        headers: broadcastHeaders(s.kind, s.token, site),
      };
    });
    // The same emails in the same batch never go out twice, even if this request is repeated after a timeout.
    const key = `lifecycle-${createHash("sha256").update(chunk.map((s) => s.id).join(",")).digest("hex").slice(0, 48)}`;
    const r = await (deps.send ?? sendEmailBatch)(msgs, { idempotencyKey: key }, { env });
    const results: Outcome[] = chunk.map((c, j) =>
      r.status === "provider_accepted" ? { id: c.id, status: "sent", provider_id: r.ids[j] }
        : r.status === "failed" && !r.retryable ? { id: c.id, status: "failed", error: r.error }
        : { id: c.id, status: "retry", error: r.error });
    const fin = await db.rpc("lifecycle_finish", { p_results: results });
    if (fin.error) throw new Error(`lifecycle_finish failed: ${fin.error.message.slice(0, 160)}`);
    results.forEach((x, j) => {
      out[x.status === "sent" ? "sent" : x.status === "failed" ? "failed" : "retry"]++;
      if (x.status === "sent") out.byEmail[chunk[j].key] = (out.byEmail[chunk[j].key] ?? 0) + 1;
    });
    if (r.status !== "provider_accepted" && (r.status === "not_configured" || r.retryable)) {
      // The provider is busy: forget the rest of the claims, so they are considered again on the next run.
      const rest = claimed.sends.slice(i + CHUNK).map((c): Outcome => ({ id: c.id, status: "retry", error: r.error }));
      if (rest.length) {
        const back = await db.rpc("lifecycle_finish", { p_results: rest });
        if (back.error) throw new Error(`lifecycle_finish failed: ${back.error.message.slice(0, 160)}`);
        out.retry += rest.length;
      }
      break;
    }
  }
  return out;
}
