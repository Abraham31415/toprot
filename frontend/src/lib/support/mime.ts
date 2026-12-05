// A small MIME reader for inbound support email (RFC 5322, 2045-2047, 2231). It extracts only what the inbox keeps: the sender, the
// subject, the threading headers, the first plain-text and HTML parts, and the name, type and size of every attachment. No dependency.

export type ParsedAddress = { address: string; name: string };
export type ParsedAttachment = { filename: string; mimeType: string; size: number };
export type ParsedEmail = {
  from: ParsedAddress | null;
  subject: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  text: string | null;
  html: string | null;
  attachments: ParsedAttachment[];
};

type Headers = Map<string, string[]>;
type Part = { headers: Headers; body: string };

const MAX_DEPTH = 8;
const MAX_PARTS = 200;

/** Bytes as a "binary" string: one character per byte, so nothing is lost before the charset is known. */
const toBinary = (raw: Uint8Array | ArrayBuffer | string): string =>
  typeof raw === "string" ? raw : Buffer.from(raw instanceof Uint8Array ? raw : new Uint8Array(raw)).toString("latin1");

const binaryToBytes = (s: string): Uint8Array => Buffer.from(s, "latin1");

function decodeBytes(bytes: Uint8Array, charset: string | undefined): string {
  const cs = (charset || "utf-8").trim().toLowerCase().replace(/^(?:x-|cp-?)(?=\d)/, "windows-");
  try {
    return new TextDecoder(cs === "us-ascii" || cs === "ascii" ? "utf-8" : cs).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Header text that arrived as raw bytes: UTF-8 when it is valid UTF-8 (RFC 6532), otherwise Latin-1. */
function rawHeaderText(s: string): string {
  if (!/[\x80-\xff]/.test(s)) return s;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(binaryToBytes(s)); } catch { return s; }
}

function splitHeadBody(s: string): [string, string] {
  const m = /\r?\n\r?\n/.exec(s);
  return m ? [s.slice(0, m.index), s.slice(m.index + m[0].length)] : [s, ""];
}

function parseHeaders(head: string): Headers {
  const out: Headers = new Map();
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    const list = out.get(k) ?? [];
    list.push(line.slice(i + 1).trim());
    out.set(k, list);
  }
  return out;
}

const header = (h: Headers, k: string): string | null => h.get(k)?.[0] ?? null;

/** RFC 2047 encoded words; whitespace between two encoded words is dropped. */
export function decodeWords(v: string): string {
  const joined = v.replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, "$1");
  return rawHeaderText(joined).replace(/=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi, (_m, cs: string, enc: string, data: string) => {
    const charset = cs.split("*")[0];
    const bytes = enc.toLowerCase() === "b"
      ? new Uint8Array(Buffer.from(data, "base64"))
      : binaryToBytes(data.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_x, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))));
    return decodeBytes(bytes, charset);
  });
}

/** "text/plain; charset=utf-8; name*=UTF-8''r%C3%A9sum%C3%A9.pdf" → { value, params } (RFC 2045 and 2231). */
export function parseParams(v: string | null): { value: string; params: Record<string, string> } {
  if (!v) return { value: "", params: {} };
  const parts: string[] = [];
  let cur = ""; let quoted = false;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (c === '"' && v[i - 1] !== "\\") quoted = !quoted;
    if (c === ";" && !quoted) { parts.push(cur); cur = ""; } else cur += c;
  }
  parts.push(cur);
  const value = (parts.shift() ?? "").trim().toLowerCase();
  const plain: Record<string, string> = {};
  const extended: Record<string, { i: number; v: string; enc: boolean }[]> = {};
  for (const p of parts) {
    const eq = p.indexOf("=");
    if (eq < 0) continue;
    const key = p.slice(0, eq).trim().toLowerCase();
    let val = p.slice(eq + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1).replace(/\\(.)/g, "$1");
    const m = /^([^*]+)\*(?:(\d+)\*?|)$/.exec(key);
    if (m) (extended[m[1]] ??= []).push({ i: m[2] ? Number(m[2]) : 0, v: val, enc: key.endsWith("*") });
    else plain[key] = decodeWords(val);
  }
  for (const [k, pieces] of Object.entries(extended)) {
    pieces.sort((a, b) => a.i - b.i);
    let charset = "utf-8";
    const bin = pieces.map((p, n) => {
      let s = p.v;
      if (n === 0 && p.enc) { const q = /^([^']*)'[^']*'(.*)$/.exec(s); if (q) { charset = q[1] || charset; s = q[2]; } }
      return p.enc ? s.replace(/%([0-9a-f]{2})/gi, (_x, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))) : s;
    }).join("");
    plain[k] = decodeBytes(binaryToBytes(bin), charset);
  }
  return { value, params: plain };
}

function decodeTransfer(body: string, encoding: string | null): Uint8Array {
  const enc = (encoding ?? "").trim().toLowerCase();
  if (enc === "base64") return new Uint8Array(Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ""), "base64"));
  if (enc === "quoted-printable") {
    return binaryToBytes(body.replace(/=\r?\n/g, "").replace(/=([0-9a-f]{2})/gi, (_x, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))));
  }
  return binaryToBytes(body);
}

function splitMultipart(body: string, boundary: string): string[] {
  const marker = `--${boundary}`;
  const out: string[] = [];
  const lines = body.split(/\r?\n/);
  let cur: string[] | null = null;
  for (const line of lines) {
    const t = line.trimEnd();
    if (t === `${marker}--`) { if (cur) out.push(cur.join("\r\n")); return out; }
    if (t === marker) { if (cur) out.push(cur.join("\r\n")); cur = []; continue; }
    if (cur) cur.push(line);
  }
  if (cur) out.push(cur.join("\r\n"));
  return out;
}

/** "Name" <a@b.c>, Name <a@b.c>, or a@b.c. Only the first address of a list. */
export function parseAddress(v: string | null): ParsedAddress | null {
  if (!v) return null;
  const s = decodeWords(v).trim();
  const angle = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(s);
  if (angle) return { address: angle[2].toLowerCase(), name: angle[1].trim().replace(/^"(.*)"$/, "$1").replace(/\\(.)/g, "$1").trim() };
  const bare = /([^\s<>,;"]+@[^\s<>,;"]+)/.exec(s);
  if (!bare) return null;
  const comment = /\(([^)]*)\)/.exec(s)?.[1]?.trim() ?? "";
  return { address: bare[1].toLowerCase(), name: comment };
}

export function parseEmail(raw: Uint8Array | ArrayBuffer | string): ParsedEmail {
  const [head, body] = splitHeadBody(toBinary(raw));
  const top = parseHeaders(head);
  const out: ParsedEmail = {
    from: parseAddress(header(top, "from")) ?? parseAddress(header(top, "sender")),
    subject: decodeWords(header(top, "subject") ?? "").replace(/\s+/g, " ").trim(),
    messageId: header(top, "message-id")?.trim() || null,
    inReplyTo: header(top, "in-reply-to")?.trim() || null,
    references: top.get("references")?.join(" ").trim() || null,
    text: null, html: null, attachments: [],
  };
  let parts = 0;
  const walk = (p: Part, depth: number) => {
    if (++parts > MAX_PARTS) return;
    const ct = parseParams(header(p.headers, "content-type") ?? "text/plain");
    const type = ct.value || "text/plain";
    const disp = parseParams(header(p.headers, "content-disposition"));
    if (type.startsWith("multipart/") && ct.params.boundary && depth < MAX_DEPTH) {
      for (const chunk of splitMultipart(p.body, ct.params.boundary)) {
        const [h, b] = splitHeadBody(chunk);
        walk({ headers: parseHeaders(h), body: b }, depth + 1);
      }
      return;
    }
    const bytes = decodeTransfer(p.body, header(p.headers, "content-transfer-encoding"));
    const filename = disp.params.filename || ct.params.name || "";
    const isAttachment = disp.value === "attachment" || !!filename || !type.startsWith("text/");
    if (!isAttachment && type === "text/plain" && out.text === null) { out.text = decodeBytes(bytes, ct.params.charset); return; }
    if (!isAttachment && type === "text/html" && out.html === null) { out.html = decodeBytes(bytes, ct.params.charset); return; }
    if (isAttachment) out.attachments.push({ filename: filename || (type === "message/rfc822" ? "forwarded-message.eml" : ""), mimeType: type, size: bytes.byteLength });
  };
  walk({ headers: top, body }, 0);
  return out;
}
