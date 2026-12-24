import { isPlaceholderEmail } from "@/lib/auth/no-email";
// Outbound email through Resend's REST API. The result says exactly what happened, and callers must never tell a person that an email
// "was sent" unless the status is provider_accepted (Resend accepted the message; it does not promise inbox delivery).

export type EmailResult =
  | { status: "provider_accepted"; id: string | null }
  | { status: "not_configured"; error: string }
  | { status: "failed"; error: string };

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Overrides the default sender (COLLAB_FROM_EMAIL). Must be on a domain verified in Resend. */
  from?: string;
  replyTo?: string;
  /** Extra headers, such as In-Reply-To and References for a reply. */
  headers?: Record<string, string>;
  /** Files, as base64. Only sendEmail sends them; the batch endpoint does not take attachments. */
  attachments?: { filename: string; content: string; contentType?: string }[];
};

export function emailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.RESEND_API_KEY && !!(env.COLLAB_FROM_EMAIL || env.AI_ALERT_FROM_EMAIL);
}

export async function sendEmail(msg: EmailMessage, deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {}): Promise<EmailResult> {
  // An account made with ORCID that has not added its email yet: there is nobody to send to.
  if (isPlaceholderEmail(msg.to)) return { status: "failed", error: "This account has no email address yet." };
  const env = deps.env ?? process.env;
  const key = env.RESEND_API_KEY;
  const from = msg.from || env.COLLAB_FROM_EMAIL || env.AI_ALERT_FROM_EMAIL;
  if (!key) return { status: "not_configured", error: "RESEND_API_KEY is not set" };
  if (!from) return { status: "not_configured", error: "COLLAB_FROM_EMAIL is not set" };
  const headers = msg.headers && Object.keys(msg.headers).length ? msg.headers : undefined;
  try {
    const res = await (deps.fetch ?? fetch)("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: msg.to, subject: msg.subject, text: msg.text,
        ...(msg.html ? { html: msg.html } : {}), ...(msg.replyTo ? { reply_to: msg.replyTo } : {}), ...(headers ? { headers } : {}),
        ...(msg.attachments?.length ? { attachments: msg.attachments.map((a) => ({ filename: a.filename, content: a.content, ...(a.contentType ? { content_type: a.contentType } : {}) })) } : {}),
      }),
      signal: AbortSignal.timeout(msg.attachments?.length ? 30_000 : 10_000),
    });
    if (!res.ok) return { status: "failed", error: `Resend responded ${res.status}` };
    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    return { status: "provider_accepted", id: body?.id ?? null };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 200) : "Network error" };
  }
}

export type BatchResult =
  | { status: "provider_accepted"; ids: (string | null)[] }
  | { status: "not_configured"; error: string }
  /** retryable: the provider was busy, over a limit or unreachable, so the same emails may be tried again later. */
  | { status: "failed"; error: string; retryable: boolean };

/**
 * Up to 100 separate emails in one request (Resend's batch endpoint). Either all are accepted or none is. The ids come back in the
 * order of the messages. The idempotency key makes a repeated request (same key within 24 hours) send nothing twice.
 */
export async function sendEmailBatch(
  msgs: EmailMessage[],
  opts: { idempotencyKey?: string } = {},
  deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {},
): Promise<BatchResult> {
  const env = deps.env ?? process.env;
  const key = env.RESEND_API_KEY;
  if (!key) return { status: "not_configured", error: "RESEND_API_KEY is not set" };
  if (msgs.length === 0) return { status: "provider_accepted", ids: [] };
  if (msgs.length > 100) return { status: "failed", error: "At most 100 emails per batch", retryable: false };
  // Accounts made with ORCID that have no email yet are left out; their places in the result have no id.
  if (msgs.some((m) => isPlaceholderEmail(m.to))) {
    const real = msgs.map((m, i) => [m, i] as const).filter(([m]) => !isPlaceholderEmail(m.to));
    if (!real.length) return { status: "provider_accepted", ids: msgs.map(() => null) };
    const r = await sendEmailBatch(real.map(([m]) => m), opts, deps);
    if (r.status !== "provider_accepted") return r;
    const ids: (string | null)[] = msgs.map(() => null);
    real.forEach(([, i], k) => { ids[i] = r.ids[k] ?? null; });
    return { status: "provider_accepted", ids };
  }
  const fallback = env.COLLAB_FROM_EMAIL || env.AI_ALERT_FROM_EMAIL;
  if (msgs.some((m) => !(m.from || fallback))) return { status: "not_configured", error: "No sender address is set" };
  const body = msgs.map((m) => ({
    from: m.from || fallback, to: [m.to], subject: m.subject, text: m.text,
    ...(m.html ? { html: m.html } : {}), ...(m.replyTo ? { reply_to: m.replyTo } : {}),
    ...(m.headers && Object.keys(m.headers).length ? { headers: m.headers } : {}),
  }));
  try {
    const res = await (deps.fetch ?? fetch)("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey.slice(0, 256) } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return { status: "failed", error: `Resend responded ${res.status}`, retryable: res.status === 429 || res.status >= 500 };
    const out = (await res.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    return { status: "provider_accepted", ids: msgs.map((_, i) => out?.data?.[i]?.id ?? null) };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 200) : "Network error", retryable: true };
  }
}
