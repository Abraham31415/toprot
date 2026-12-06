import { createHash } from "node:crypto";
import { sendEmailBatch, type EmailMessage } from "@/lib/email/send";
import { SITE_URL } from "@/lib/site";
import { broadcastHeaders, broadcastSender, broadcastText, type BroadcastKind } from "./compose";

// Sends the next group emails. The database decides who is next and how many the shared quota still allows (broadcast_claim); this
// only builds each person's email, hands batches to Resend and records the answer (broadcast_finish). Called right after an
// administrator starts a send, by "Send more now", and once a day by the scheduled job for whatever the daily quota held back.

type Db = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Claimed = {
  recipients: { id: string; broadcast_id: string; email: string; name: string | null; token: string }[];
  broadcasts: Record<string, { subject: string; body: string; kind: BroadcastKind }>;
  quota_left: number;
};
type Outcome = { id: string; status: "sent" | "failed" | "retry"; provider_id?: string | null; error?: string | null };

export type DispatchResult = { claimed: number; sent: number; failed: number; retry: number; notConfigured: boolean };

const CHUNK = 50;

export async function dispatchBroadcasts(
  db: Db,
  deps: { send?: typeof sendEmailBatch; env?: Record<string, string | undefined>; site?: string } = {},
  limit = 100,
): Promise<DispatchResult> {
  const env = deps.env ?? process.env;
  const out: DispatchResult = { claimed: 0, sent: 0, failed: 0, retry: 0, notConfigured: false };
  const sender = broadcastSender(env);
  if (!sender || !env.RESEND_API_KEY) return { ...out, notConfigured: true };

  const { data, error } = await db.rpc("broadcast_claim", { p_limit: limit });
  if (error) throw new Error(`broadcast_claim failed: ${error.message.slice(0, 160)}`);
  const claimed = data as Claimed;
  out.claimed = claimed.recipients.length;

  for (let i = 0; i < claimed.recipients.length; i += CHUNK) {
    const chunk = claimed.recipients.slice(i, i + CHUNK);
    const msgs: EmailMessage[] = chunk.map((r) => {
      const b = claimed.broadcasts[r.broadcast_id];
      return {
        from: sender.from, ...(sender.replyTo ? { replyTo: sender.replyTo } : {}), to: r.email, subject: b.subject,
        text: broadcastText({ body: b.body, kind: b.kind, name: r.name, token: r.token }, deps.site ?? SITE_URL),
        headers: broadcastHeaders(b.kind, r.token, deps.site ?? SITE_URL),
      };
    });
    // The same people in the same batch never get it twice, even if this request is repeated after a timeout.
    const key = `broadcast-${createHash("sha256").update(chunk.map((r) => r.id).join(",")).digest("hex").slice(0, 48)}`;
    const r = await (deps.send ?? sendEmailBatch)(msgs, { idempotencyKey: key }, { env });
    const results: Outcome[] = chunk.map((c, j) =>
      r.status === "provider_accepted" ? { id: c.id, status: "sent", provider_id: r.ids[j] }
        : r.status === "failed" && !r.retryable ? { id: c.id, status: "failed", error: r.error }
        : { id: c.id, status: "retry", error: r.error });
    const fin = await db.rpc("broadcast_finish", { p_results: results });
    if (fin.error) throw new Error(`broadcast_finish failed: ${fin.error.message.slice(0, 160)}`);
    for (const x of results) out[x.status === "sent" ? "sent" : x.status === "failed" ? "failed" : "retry"]++;
    if (r.status !== "provider_accepted" && (r.status === "not_configured" || r.retryable)) {
      // The provider is busy or not set up: put the rest back for the next run instead of failing them now.
      const rest = claimed.recipients.slice(i + CHUNK).map((c): Outcome => ({ id: c.id, status: "retry", error: r.error }));
      if (rest.length) {
        const back = await db.rpc("broadcast_finish", { p_results: rest });
        if (back.error) throw new Error(`broadcast_finish failed: ${back.error.message.slice(0, 160)}`);
        out.retry += rest.length;
      }
      break;
    }
  }
  return out;
}
