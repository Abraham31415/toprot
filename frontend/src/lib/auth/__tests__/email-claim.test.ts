import { describe, expect, it, vi } from "vitest";
import { readEmailClaim, signEmailClaim } from "../email-claim";
import { isPlaceholderEmail, placeholderEmail } from "../no-email";
import { sendEmail, sendEmailBatch } from "@/lib/email/send";

const K = "k".repeat(40), NOW = Date.UTC(2026, 11, 24);

describe("email confirmation link for accounts made with ORCID", () => {
  it("reads back what it signed for a day, and refuses edits or another key", () => {
    const t = signEmailClaim("u1", "A@B.org", NOW, K)!;
    expect(readEmailClaim(t, NOW + 3600_000, K)).toEqual({ userId: "u1", email: "a@b.org" });
    expect(readEmailClaim(t, NOW + 25 * 3600_000, K)).toBeNull();
    expect(readEmailClaim(t, NOW, "z".repeat(40))).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "u2", e: "a@b.org", x: 9e9 })).toString("base64url");
    expect(readEmailClaim(`${forged}.${sig}`, NOW, K)).toBeNull();
    expect(readEmailClaim(`${body}.`, NOW, K)).toBeNull();
    expect(signEmailClaim("u1", "a@b.org", NOW, "")).toBeNull();
  });
});

describe("no mail to an account without an email", () => {
  const env = { RESEND_API_KEY: "k", COLLAB_FROM_EMAIL: "ToProt <hello@toprot.org>" };
  it("sends nothing to the stand-in address", async () => {
    const f = vi.fn();
    const r = await sendEmail({ to: placeholderEmail("0000-0002-1825-0097"), subject: "s", text: "t" }, { fetch: f as unknown as typeof fetch, env });
    expect(r.status).toBe("failed");
    expect(f).not.toHaveBeenCalled();
    expect(isPlaceholderEmail("a@b.org")).toBe(false);
  });
  it("leaves stand-in addresses out of a batch and keeps the others' ids in place", async () => {
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body)).map((m: { to: string[] }) => m.to[0])).toEqual(["a@b.org", "c@d.org"]);
      return new Response(JSON.stringify({ data: [{ id: "1" }, { id: "2" }] }), { status: 200 });
    });
    const r = await sendEmailBatch([{ to: "a@b.org", subject: "s", text: "t" }, { to: placeholderEmail("0000-0002-1825-0097"), subject: "s", text: "t" }, { to: "c@d.org", subject: "s", text: "t" }], {}, { fetch: f as unknown as typeof fetch, env });
    expect(r).toEqual({ status: "provider_accepted", ids: ["1", null, "2"] });
  });
});
