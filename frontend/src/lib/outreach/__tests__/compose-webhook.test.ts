/* eslint-disable @typescript-eslint/no-explicit-any -- stand-in database answers are plain objects */
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { campaignLink, outreachHeaders, outreachSender, outreachText } from "../compose";
import { dispatchOutreach } from "../dispatch";
import { readResendEvent, verifyResendWebhook } from "../webhook";

const ENV = { RESEND_API_KEY: "re_x", OUTREACH_FROM_EMAIL: "Jane at ToProt <hello@toprot.org>", SUPPORT_FROM_EMAIL: "ToProt Support <support@toprot.org>",
  OUTREACH_SENDER_NAME: "Jane Doe", OUTREACH_POSTAL_ADDRESS: "ToProt, PO Box 1, Kampala, Uganda" };
const TOKEN = "a".repeat(64);
const SITE = "https://www.toprot.org";

describe("outreach email", () => {
  it("lists every missing setting and refuses to send without them", async () => {
    expect(outreachSender({})).toEqual({ ok: false, missing: ["RESEND_API_KEY", "OUTREACH_FROM_EMAIL", "SUPPORT_FROM_EMAIL", "OUTREACH_SENDER_NAME", "OUTREACH_POSTAL_ADDRESS"] });
    let claimed = false;
    const r = await dispatchOutreach({ rpc: async () => { claimed = true; return { data: null, error: null }; } }, { env: {} });
    expect(r.missing).toHaveLength(5);
    expect(claimed).toBe(false);
  });

  it("puts the campaign link, the sender, the postal address and the person's unsubscribe link in every email", () => {
    const cfg = outreachSender(ENV);
    if (!cfg.ok) throw new Error("not configured");
    expect(cfg.sender).toEqual({ from: "Jane at ToProt <hello@toprot.org>", replyTo: "support@toprot.org", name: "Jane Doe", postal: "ToProt, PO Box 1, Kampala, Uganda" });
    const text = outreachText({ body: "Dear Jane,\nTry it at {link}.\n\nBest regards,", token: TOKEN, campaign: "ug-jan-abc123", sender: cfg.sender }, SITE);
    expect(text).toContain(`Try it at ${campaignLink("ug-jan-abc123", SITE)}.`);
    expect(campaignLink("ug-jan-abc123", SITE)).toBe("https://www.toprot.org/?utm_source=outreach&utm_medium=email&utm_campaign=ug-jan-abc123");
    expect(text).toContain("Best regards,\nJane Doe\nToProt (www.toprot.org)");
    expect(text).toContain("ToProt, PO Box 1, Kampala, Uganda");
    expect(text).toContain(`https://www.toprot.org/unsubscribe/${TOKEN}`);
    expect(text).not.toContain("{link}");
    expect(outreachHeaders(TOKEN, SITE)).toEqual({ "List-Unsubscribe": `<https://www.toprot.org/api/unsubscribe/${TOKEN}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  });

  it("hands claimed emails to the sender (stood in here, nothing is sent) and records the answers", async () => {
    const calls: any[] = []; const finished: any[] = [];
    const db = { rpc: async (fn: string, args: any) => {
      if (fn === "outreach_claim") return { data: { recipients: [{ id: "r1", email: "a@uni.ac.ug", subject: "Hi", body: "x {link}", token: TOKEN, campaign: "c-abc" }] }, error: null };
      finished.push(args.p_results); return { data: {}, error: null };
    } };
    const r = await dispatchOutreach(db, { env: ENV, site: SITE, send: (async (msgs: any, opts: any) => { calls.push({ msgs, opts }); return { status: "provider_accepted", ids: ["re_1"] }; }) as any });
    expect(r).toMatchObject({ claimed: 1, sent: 1, failed: 0, retry: 0 });
    expect(calls[0].msgs[0]).toMatchObject({ to: "a@uni.ac.ug", from: "Jane at ToProt <hello@toprot.org>", replyTo: "support@toprot.org", subject: "Hi" });
    expect(calls[0].msgs[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(calls[0].opts.idempotencyKey).toMatch(/^outreach-[0-9a-f]{48}$/);
    expect(finished[0]).toEqual([{ id: "r1", status: "sent", provider_id: "re_1" }]);
  });
});

describe("Resend webhook", () => {
  const secret = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
  const sign = (id: string, ts: string, body: string) => createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest("base64");
  const now = 1_800_000_000_000;
  const ts = String(now / 1000);
  const body = JSON.stringify({ type: "email.bounced", data: { email_id: "re_1", bounce: { type: "Permanent" } } });
  const headers = (sig: string, t = ts) => new Headers({ "svix-id": "msg_1", "svix-timestamp": t, "svix-signature": sig });

  it("accepts a correct signature among several, and nothing else", () => {
    expect(verifyResendWebhook(body, headers(`v1,bm90IGl0 v1,${sign("msg_1", ts, body)}`), secret, now)).toBe(true);
    expect(verifyResendWebhook(`${body} `, headers(`v1,${sign("msg_1", ts, body)}`), secret, now)).toBe(false);
    expect(verifyResendWebhook(body, headers(`v1,${sign("msg_2", ts, body)}`), secret, now)).toBe(false);
    expect(verifyResendWebhook(body, headers(`v1,${sign("msg_1", ts, body)}`), undefined, now)).toBe(false);
    const old = String(now / 1000 - 600);
    expect(verifyResendWebhook(body, headers(`v1,${sign("msg_1", old, body)}`, old), secret, now)).toBe(false);
  });

  it("reads delivered, bounced and complained events, and treats a temporary bounce as not permanent", () => {
    expect(readResendEvent(JSON.parse(body))).toEqual({ kind: "bounced", emailId: "re_1", permanent: true });
    expect(readResendEvent({ type: "email.bounced", data: { email_id: "re_2", bounce: { type: "Temporary" } } })).toEqual({ kind: "bounced", emailId: "re_2", permanent: false });
    expect(readResendEvent({ type: "email.complained", data: { email_id: "re_3" } })).toMatchObject({ kind: "complained" });
    expect(readResendEvent({ type: "email.delivered", data: { email_id: "re_4" } })).toMatchObject({ kind: "delivered" });
    expect(readResendEvent({ type: "email.opened", data: { email_id: "re_5" } })).toBeNull();
  });
});
