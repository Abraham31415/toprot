import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Secrets that ToProt keeps for a researcher (a Zotero key, a cloud storage token) are sealed with AES-256-GCM before they are stored.
// The key is SECRETS_KEY: 32 random bytes, base64 (for example `openssl rand -base64 32`). Server only. Without it, nothing that needs
// a stored secret can be switched on. A sealed value names its format version so the key or method can be changed later.

function key(): Buffer | null {
  const raw = process.env.SECRETS_KEY;
  if (!raw) return null;
  const k = Buffer.from(raw, "base64");
  return k.length === 32 ? k : null;
}

export const secretsConfigured = () => key() !== null;

export function sealSecret(plain: string): string {
  const k = key();
  if (!k) throw new Error("SECRETS_KEY is not set.");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

/** The secret, or null when it was sealed with another key or has been altered. */
export function openSecret(sealed: string): string | null {
  const k = key();
  const [v, iv, tag, ct] = sealed.split(".");
  if (!k || v !== "v1" || !iv || !tag || !ct) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}
