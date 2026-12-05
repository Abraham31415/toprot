import { sendEmail, type EmailResult } from "@/lib/email/send";

// Sending from the admin inbox. The database records the message first (limits, audit entry, status 'sending'), then Resend is asked,
// then the provider's answer is recorded. The administrator is told "sent" only when Resend accepted the message.

export type SupportSender = { from: string; address: string };

/** SUPPORT_FROM_EMAIL, such as "ToProt Support <support@toprot.org>". Null when it is not set or not an address. */
export function supportSender(env: Record<string, string | undefined> = process.env): SupportSender | null {
  const from = env.SUPPORT_FROM_EMAIL?.trim();
  if (!from) return null;
  const address = (from.match(/<([^<>\s]+@[^<>\s]+)>\s*$/)?.[1] ?? from).trim().toLowerCase();
  return /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(address) ? { from, address } : null;
}

export type Begun = {
  message_id: string;
  thread_id: string;
  to: string;
  subject: string;
  in_reply_to: string | null;
  references: string[];
  quote: { from: string; at: string; body: string } | null;
};

/** The plain-text email: the administrator's words, then the message being answered, quoted the usual way. */
export function composeText(body: string, quote: Begun["quote"], tz = "UTC"): string {
  const text = body.replace(/\r\n/g, "\n").trim();
  if (!quote) return text;
  const when = new Date(quote.at).toLocaleString("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const quoted = quote.body.replace(/\r\n/g, "\n").split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
  return `${text}\n\nOn ${when}, ${quote.from} wrote:\n${quoted}`;
}

/** Message-ID headers that keep a reply in the recipient's own thread. */
export function threadHeaders(b: Pick<Begun, "in_reply_to" | "references">): Record<string, string> {
  if (!b.in_reply_to) return {};
  const refs = (b.references.length ? b.references : [b.in_reply_to]).join(" ");
  return { "In-Reply-To": b.in_reply_to, References: refs };
}

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export type SendOutcome = { status: EmailResult["status"]; threadId: string; to: string; error?: string };

export async function sendSupportEmail(
  rpc: Rpc,
  input: { thread: string | null; to: string | null; subject: string | null; body: string; ip: string | null },
  deps: { env?: Record<string, string | undefined>; send?: typeof sendEmail; tz?: string } = {},
): Promise<SendOutcome> {
  const env = deps.env ?? process.env;
  const sender = supportSender(env);
  if (!sender) throw new SupportNotConfigured();
  const b = (await rpc("admin_support_begin_send", {
    p_thread: input.thread, p_to: input.to, p_subject: input.subject, p_body: input.body, p_from: sender.address, p_ip: input.ip,
  })) as Begun;
  const r = await (deps.send ?? sendEmail)(
    { from: sender.from, replyTo: sender.address, to: b.to, subject: b.subject, text: composeText(input.body, b.quote, deps.tz), headers: threadHeaders(b) },
    { env },
  );
  await rpc("admin_support_finish_send", {
    p_message: b.message_id, p_status: r.status, p_provider_id: r.status === "provider_accepted" ? r.id : null, p_error: r.status === "provider_accepted" ? null : r.error,
  });
  return { status: r.status, threadId: b.thread_id, to: b.to, ...(r.status === "provider_accepted" ? {} : { error: r.error }) };
}

export class SupportNotConfigured extends Error {
  constructor() { super("SUPPORT_FROM_EMAIL is not set"); }
}
