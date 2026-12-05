import { parseEmail } from "./mime";

// Turns a raw inbound email (RFC 5322, as the Cloudflare Email Worker received it) into the plain record the database stores.
// HTML is reduced to text here and is never rendered in the console. Attachments are described (name, type, size), not kept.

export type InboundRecord = {
  mailbox: string | null;
  from_email: string;
  from_name: string | null;
  subject: string;
  body: string;
  message_id: string | null;
  in_reply_to: string | null;
  references: string[];
  attachments: { name: string; type: string; size: number }[];
  truncated: boolean;
};

export const MAX_BODY_CHARS = 100_000;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

/** Plain text from an HTML email body: blocks become line breaks, links keep their address, everything else is dropped. */
export function htmlToText(html: string): string {
  const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
  return decode(
    html
      .replace(/<(script|style|head|title)[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<a\s[^>]*href\s*=\s*["']?(https?:[^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, href: string, label: string) => {
        const text = label.replace(/<[^>]+>/g, "").trim();
        return text && text !== href ? `${text} (${href})` : href;
      })
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/(p|div|h[1-6]|tr|table|blockquote|ul|ol|section|article)\s*>/gi, "\n\n")
      .replace(/<(p|div|h[1-6]|tr|blockquote|section|article)[^>]*>/gi, "\n")
      .replace(/<\/t[dh]\s*>/gi, "\t")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "<a@b> <c@d>" → ["<a@b>", "<c@d>"]. */
export function splitMessageIds(v: string | null | undefined): string[] {
  if (!v) return [];
  const ids = v.match(/<[^<>\s]+>/g);
  return (ids ?? v.split(/\s+/)).map((s) => s.trim()).filter(Boolean).slice(0, 50);
}

export function parseInbound(raw: ArrayBuffer | Uint8Array | string, envelope: { from?: string | null; to?: string | null; truncated?: boolean } = {}): InboundRecord {
  const email = parseEmail(raw);
  const fromAddr = (email.from?.address || envelope.from || "").trim().toLowerCase();
  let body = (email.text && email.text.trim()) ? email.text : email.html ? htmlToText(email.html) : "";
  body = body.replace(/\r\n/g, "\n").trim();
  if (body.length > MAX_BODY_CHARS) body = `${body.slice(0, MAX_BODY_CHARS)}\n\n[The rest of this message was cut off. Read the full copy in the forwarding mailbox.]`;
  if (envelope.truncated) {
    body = `${body ? `${body}\n\n` : ""}[This message was too large to copy into the inbox in full. Only its headers were kept. Read it in the forwarding mailbox.]`;
  }
  const attachments = email.attachments.slice(0, 50).map((a) => ({
    name: (a.filename || "(unnamed)").slice(0, 200),
    type: (a.mimeType || "application/octet-stream").slice(0, 100),
    size: a.size,
  }));
  return {
    mailbox: envelope.to?.trim().toLowerCase() || null,
    from_email: fromAddr,
    from_name: email.from?.name?.trim() || null,
    subject: (email.subject ?? "").trim().slice(0, 300),
    body,
    message_id: email.messageId?.trim() || null,
    in_reply_to: splitMessageIds(email.inReplyTo)[0] ?? null,
    references: splitMessageIds(email.references),
    attachments,
    truncated: !!envelope.truncated,
  };
}
