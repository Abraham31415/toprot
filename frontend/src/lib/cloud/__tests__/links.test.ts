import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sealSecret } from "@/lib/crypto/secrets";
import { cloudMeta, linkState, validFileId } from "../links";

beforeEach(() => {
  process.env.SECRETS_KEY = Buffer.alloc(32, 9).toString("base64");
  process.env.GOOGLE_DRIVE_CLIENT_ID = "g"; process.env.GOOGLE_DRIVE_CLIENT_SECRET = "s";
  process.env.MICROSOFT_CLIENT_ID = "m"; process.env.MICROSOFT_CLIENT_SECRET = "s";
});

// A connection whose access token is still good, so no refresh call is made.
function db(provider: "google" | "microsoft") {
  const row = { user_id: "U", provider, refresh_token_sealed: sealSecret("R"), access_token_sealed: sealSecret("A"), access_expires_at: new Date(Date.now() + 3600_000).toISOString(), status: "ok" };
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: row, error: null }), update: () => q, then: (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r) };
  return { from: () => q } as unknown as SupabaseClient;
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe("where a linked copy stands", () => {
  const link = { cloud_version: "v1", local_revision: 10 };
  it("compares both sides with the last sync", () => {
    expect(linkState(link, { name: "a", version: "v1", webUrl: null, native: false }, 10)).toBe("same");
    expect(linkState(link, { name: "a", version: "v1", webUrl: null, native: false }, 12)).toBe("toprot");
    expect(linkState(link, { name: "a", version: "v2", webUrl: null, native: false }, 10)).toBe("cloud");
    expect(linkState(link, { name: "a", version: "v2", webUrl: null, native: false }, 11)).toBe("both");
    expect(linkState(link, "gone", 11)).toBe("gone");
  });
  it("accepts only well-formed file ids", () => {
    expect(validFileId("google", "1AbC_dEf-GhIjKlMn")).toBe(true);
    expect(validFileId("google", "../x")).toBe(false);
    expect(validFileId("microsoft", "01ABC!123")).toBe(true);
  });
});

describe("reading the cloud copy", () => {
  it("uses Google's modified time and notices a trashed file", async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain("fields=id,name,modifiedTime,webViewLink,trashed,mimeType");
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer A");
      return json({ name: "Protocol.docx", modifiedTime: "2027-01-01T10:00:00Z", webViewLink: "https://docs.google.com/x", mimeType: "application/vnd.google-apps.document" });
    });
    expect(await cloudMeta(db("google"), "U", "google", "1AbC_dEf-GhIjKlMn", f as unknown as typeof fetch)).toEqual({ name: "Protocol.docx", version: "2027-01-01T10:00:00Z", webUrl: "https://docs.google.com/x", native: true });
    const trashed = vi.fn(async () => json({ name: "x", trashed: true }));
    expect(await cloudMeta(db("google"), "U", "google", "1AbC_dEf-GhIjKlMn", trashed as unknown as typeof fetch)).toBe("gone");
  });
  it("uses OneDrive's content tag and notices a deleted file", async () => {
    const f = vi.fn(async () => json({ name: "Ch1.docx", cTag: "c:{1},3", webUrl: "https://onedrive.live.com/x" }));
    expect(await cloudMeta(db("microsoft"), "U", "microsoft", "01ABC!123", f as unknown as typeof fetch)).toMatchObject({ version: "c:{1},3", native: false });
    const gone = vi.fn(async () => new Response(null, { status: 404 }));
    expect(await cloudMeta(db("microsoft"), "U", "microsoft", "01ABC!123", gone as unknown as typeof fetch)).toBe("gone");
    expect(await cloudMeta(db("microsoft"), "U", "microsoft", "bad id", gone as unknown as typeof fetch)).toBe("gone");
  });
});
