// Cloudflare Email Worker for ToProt's support address.
//
// For every email routed to it (Cloudflare dashboard > toprot.org > Email > Email Routing > Routing rules: support@toprot.org >
// "Send to a Worker"), it:
//   1. forwards the message unchanged to FORWARD_TO (your own mailbox, which must be a verified destination address), so you
//      always keep the original, attachments included;
//   2. posts a copy to the ToProt admin inbox (INBOX_URL), authenticated with INBOUND_SECRET.
// If step 2 fails, the message is still in your mailbox. Nothing here needs npm: paste this file into the dashboard editor.
//
// Variables (Worker > Settings > Variables and Secrets):
//   INBOX_URL       https://www.toprot.org/api/support/inbound
//   INBOUND_SECRET  (secret) the same value as SUPPORT_INBOUND_SECRET in Vercel, 32+ random characters
//   FORWARD_TO      (optional) your own address, for example the Gmail you read today

const MAX_BYTES = 4_000_000; // the app refuses larger bodies; bigger messages are sent as headers only

export default {
  async email(message, env) {
    const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());

    let forwardError = null;
    if (env.FORWARD_TO) {
      try { await message.forward(env.FORWARD_TO); } catch (e) { forwardError = e; console.error("forward failed", String(e)); }
    }

    let body = raw;
    let truncated = false;
    if (raw.byteLength > MAX_BYTES) {
      truncated = true;
      body = headersOnly(raw);
    }

    try {
      const res = await fetch(env.INBOX_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.INBOUND_SECRET}`,
          "Content-Type": "message/rfc822",
          "X-Toprot-Envelope-From": message.from,
          "X-Toprot-Envelope-To": message.to,
          ...(truncated ? { "X-Toprot-Truncated": "1" } : {}),
        },
        body,
      });
      if (!res.ok) console.error("inbox copy refused", res.status, await res.text().catch(() => ""));
    } catch (e) {
      console.error("inbox copy failed", String(e));
    }
    if (forwardError) console.error("the message reached the inbox copy step but not your mailbox: check FORWARD_TO is a verified destination");
  },
};

/** The header block of a raw message (everything before the first blank line). */
function headersOnly(raw) {
  for (let i = 0; i < raw.byteLength - 3; i++) {
    if (raw[i] === 13 && raw[i + 1] === 10 && raw[i + 2] === 13 && raw[i + 3] === 10) return raw.slice(0, i + 4);
    if (raw[i] === 10 && raw[i + 1] === 10) return raw.slice(0, i + 2);
  }
  return raw.slice(0, Math.min(raw.byteLength, 64_000));
}
