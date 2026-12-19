import { createHash } from "node:crypto";
import { sendEmailBatch, type EmailMessage } from "@/lib/email/send";
import { SITE_URL } from "@/lib/site";
import { outreachHeaders, outreachSender, outreachText } from "./compose";

// Sends the outreach emails that are due. The database decides who is next, checks each lead again and how many may go today
// (outreach_claim); this builds each email, hands batches to Resend and records the answer (outreach_finish). Called when an
// administrator presses "Send now" and once a day by the scheduled job.

type Db = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Claimed = { recipients: { id: string; email: string; subject: string; body: string; token: string; campaign: string }[] };
type Outcome = { id: string; status: "sent" | "failed" | "retry"; provider_id?: string | null; error?: string | null };
export type OutreachResult = { claimed: number; sent: number; failed: number; retry: number; missing: string[] };

const CHUNK = 50;

export async function dispatchOutreach(db: Db, deps: { send?: typeof sendEmailBatch; env?: Record<string, string | undefined>; site?: string } = {}, limit = 50): Promise<OutreachResult> {
  const env = deps.env ?? process.env;
  const site = deps.site ?? SITE_URL;
  const out: OutreachResult = { claimed: 0, sent: 0, failed: 0, retry: 0, missing: [] };
  const cfg = outreachSender(env);
  if (!cfg.ok) return { ...out, missing: cfg.missing };

  const { data, error } = await db.rpc("outreach_claim", { p_limit: limit });
  if (error) throw new Error(`outreach_claim failed: ${error.message.slice(0, 160)}`);
  const claimed = data as Claimed;
  out.claimed = claimed.recipients.length;

  for (let i = 0; i < claimed.recipients.length; i += CHUNK) {
    const chunk = claimed.recipients.slice(i, i + CHUNK);
    const msgs: EmailMessage[] = chunk.map((r) => ({
      from: cfg.sender.from, replyTo: cfg.sender.replyTo, to: r.email, subject: r.subject,
      text: outreachText({ body: r.body, token: r.token, campaign: r.campaign, sender: cfg.sender }, site),
      headers: outreachHeaders(r.token, site),
    }));
    // The same emails in the same batch never go twice, even if this request is repeated after a timeout.
    const key = `outreach-${createHash("sha256").update(chunk.map((r) => r.id).join(",")).digest("hex").slice(0, 48)}`;
    const r = await (deps.send ?? sendEmailBatch)(msgs, { idempotencyKey: key }, { env });
    const results: Outcome[] = chunk.map((c, j) =>
      r.status === "provider_accepted" ? { id: c.id, status: "sent", provider_id: r.ids[j] }
        : r.status === "failed" && !r.retryable ? { id: c.id, status: "failed", error: r.error }
        : { id: c.id, status: "retry", error: r.error });
    const fin = await db.rpc("outreach_finish", { p_results: results });
    if (fin.error) throw new Error(`outreach_finish failed: ${fin.error.message.slice(0, 160)}`);
    for (const x of results) out[x.status === "sent" ? "sent" : x.status === "failed" ? "failed" : "retry"]++;
    if (r.status !== "provider_accepted" && (r.status === "not_configured" || r.retryable)) {
      const rest = claimed.recipients.slice(i + CHUNK).map((c): Outcome => ({ id: c.id, status: "retry", error: r.error }));
      if (rest.length) {
        const back = await db.rpc("outreach_finish", { p_results: rest });
        if (back.error) throw new Error(`outreach_finish failed: ${back.error.message.slice(0, 160)}`);
        out.retry += rest.length;
      }
      break;
    }
  }
  return out;
}
