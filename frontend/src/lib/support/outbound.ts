import { sendEmail, type EmailResult } from "@/lib/email/send";
import { attachmentsForSend, SupportFileError, type EmailAttachment, type FileStore } from "./files";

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

/**
 * The addresses replies may be sent from: the local parts in SUPPORT_MAILBOXES (default "support,hello,billing") on the domain of
 * SUPPORT_FROM_EMAIL. The domain must be verified in Resend. The first one is always the SUPPORT_FROM_EMAIL address itself.
 */
export function supportMailboxes(env: Record<string, string | undefined> = process.env): string[] {
  const base = supportSender(env);
  if (!base) return [];
  const domain = base.address.split("@")[1];
  const locals = (env.SUPPORT_MAILBOXES ?? "support,hello,billing").split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9._+-]+$/.test(x));
  return [...new Set([base.address, ...locals.map((l) => `${l}@${domain}`)])];
}

const BRAND_SUFFIX: Record<string, string> = { hello: "", billing: " Billing", support: " Support" };

/**
 * The full sender for one of supportMailboxes(): SUPPORT_FROM_EMAIL for its own address, otherwise the brand from SUPPORT_FROM_EMAIL's
 * display name with a label for the mailbox ("ToProt Billing <billing@toprot.org>"). Null for an address replies may not come from.
 */
export function senderFor(address: string | null | undefined, env: Record<string, string | undefined> = process.env): SupportSender | null {
  const base = supportSender(env);
  const a = (address ?? "").trim().toLowerCase();
  if (!base || !supportMailboxes(env).includes(a)) return null;
  if (a === base.address) return base;
  const display = base.from.match(/^\s*"?([^"<]*?)"?\s*</)?.[1]?.trim() ?? "";
  const brand = display.split(/\s+/)[0] ?? "";
  const local = a.split("@")[0];
  const label = Object.hasOwn(BRAND_SUFFIX, local) ? BRAND_SUFFIX[local] : ` ${local.charAt(0).toUpperCase()}${local.slice(1)}`;
  const name = brand ? `${brand}${label}`.replace(/[",<>]/g, "") : "";
  return { from: name ? `${name} <${a}>` : a, address: a };
}

export type Begun = {
  message_id: string;
  /** The address the database chose to send from: the conversation's own address when allowed, otherwise the one asked for. */
  from?: string;
  thread_id: string;
  to: string;
  subject: string;
  in_reply_to: string | null;
  references: string[];
  quote: { from: string; at: string; body: string } | null;
  /** The files to attach, as the database recorded them when the send began. */
  files?: { file_id: string; name: string; type: string; size: number; sha256: string; path: string }[];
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

export type SendOutcome = { status: EmailResult["status"]; threadId: string; to: string; error?: string; attachments?: { name: string; size: number }[]; fileError?: string };

/**
 * Sends one support email. With files (ids of ready support files), the database checks them and records their names on the message;
 * the bytes are then read from the store and checked against their SHA-256 before Resend is asked. Without files nothing about files
 * is sent to the database, so sending keeps working before the files migration is applied.
 */
export async function sendSupportEmail(
  rpc: Rpc,
  input: { thread: string | null; to: string | null; subject: string | null; body: string; ip: string | null; from?: string | null; files?: string[] },
  deps: { env?: Record<string, string | undefined>; send?: typeof sendEmail; tz?: string; store?: FileStore } = {},
): Promise<SendOutcome> {
  const env = deps.env ?? process.env;
  const base = supportSender(env);
  if (!base) throw new SupportNotConfigured();
  const asked = input.from ? senderFor(input.from, env) : base;
  if (!asked) throw new SupportNotConfigured();
  const b = (await rpc("admin_support_begin_send", {
    p_thread: input.thread, p_to: input.to, p_subject: input.subject, p_body: input.body, p_from: asked.address, p_ip: input.ip,
    p_from_options: supportMailboxes(env), ...(input.files?.length ? { p_files: input.files } : {}),
  })) as Begun;
  const sender = senderFor(b.from, env) ?? asked;
  const files = b.files ?? [];
  let attachments: EmailAttachment[] = [];
  let r: EmailResult;
  let fileError: string | undefined;
  try {
    if (files.length && !deps.store) throw new SupportFileError("Files cannot be read here.");
    attachments = files.length ? await attachmentsForSend(deps.store!, files) : [];
    r = await (deps.send ?? sendEmail)(
      { from: sender.from, replyTo: sender.address, to: b.to, subject: b.subject, text: composeText(input.body, b.quote, deps.tz), headers: threadHeaders(b),
        ...(attachments.length ? { attachments } : {}) },
      { env },
    );
  } catch (e) {
    if (!(e instanceof SupportFileError)) throw e;
    r = { status: "failed", error: e.message };
    fileError = e.message;
  }
  await rpc("admin_support_finish_send", {
    p_message: b.message_id, p_status: r.status, p_provider_id: r.status === "provider_accepted" ? r.id : null, p_error: r.status === "provider_accepted" ? null : r.error,
  });
  return {
    status: r.status, threadId: b.thread_id, to: b.to, ...(r.status === "provider_accepted" ? {} : { error: r.error }),
    ...(files.length ? { attachments: files.map((f) => ({ name: f.name, size: f.size })) } : {}), ...(fileError ? { fileError } : {}),
  };
}

export class SupportNotConfigured extends Error {
  constructor() { super("SUPPORT_FROM_EMAIL is not set"); }
}
