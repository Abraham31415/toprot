import { describe, expect, it } from "vitest";
import type { EmailMessage, EmailResult } from "@/lib/email/send";
import { sendEmail } from "@/lib/email/send";
import { composeText, sendSupportEmail, SupportNotConfigured, supportSender, threadHeaders } from "../outbound";

const env = { SUPPORT_FROM_EMAIL: "ToProt Support <Support@toprot.org>", RESEND_API_KEY: "re_x" };
const begun = {
  message_id: "m1", thread_id: "t1", to: "ann@x.org", subject: "Re: Login", in_reply_to: "<in2@x>", references: ["<in1@x>", "<in2@x>"],
  quote: { from: "Ann <ann@x.org>", at: "2026-12-05T10:00:00Z", body: "Line one\n\nLine two" },
};

function fakeRpc() {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return fn === "admin_support_begin_send" ? begun : null; } };
}

describe("support sending", () => {
  it("reads the sender address from SUPPORT_FROM_EMAIL", () => {
    expect(supportSender(env)).toEqual({ from: "ToProt Support <Support@toprot.org>", address: "support@toprot.org" });
    expect(supportSender({ SUPPORT_FROM_EMAIL: "support@toprot.org" })?.address).toBe("support@toprot.org");
    expect(supportSender({})).toBeNull();
    expect(supportSender({ SUPPORT_FROM_EMAIL: "not an address" })).toBeNull();
  });

  it("quotes the message being answered and threads the reply", () => {
    expect(composeText("Thanks!\r\n", begun.quote)).toBe("Thanks!\n\nOn 5 Dec 2026, 10:00, Ann <ann@x.org> wrote:\n> Line one\n>\n> Line two");
    expect(composeText("Hello", null)).toBe("Hello");
    expect(threadHeaders(begun)).toEqual({ "In-Reply-To": "<in2@x>", References: "<in1@x> <in2@x>" });
    expect(threadHeaders({ in_reply_to: null, references: [] })).toEqual({});
  });

  it("records the message, sends it from the support address, then records that the provider accepted it", async () => {
    const { calls, rpc } = fakeRpc();
    const sent: EmailMessage[] = [];
    const send = (async (m: EmailMessage) => { sent.push(m); return { status: "provider_accepted", id: "re_1" } as EmailResult; }) as typeof sendEmail;
    const out = await sendSupportEmail(rpc, { thread: "t1", to: null, subject: null, body: "Thanks!", ip: "203.0.113.1" }, { env, send });
    expect(out).toEqual({ status: "provider_accepted", threadId: "t1", to: "ann@x.org" });
    expect(calls.map((c) => c.fn)).toEqual(["admin_support_begin_send", "admin_support_finish_send"]);
    expect(calls[0].args).toMatchObject({ p_thread: "t1", p_body: "Thanks!", p_from: "support@toprot.org", p_ip: "203.0.113.1" });
    expect(calls[1].args).toEqual({ p_message: "m1", p_status: "provider_accepted", p_provider_id: "re_1", p_error: null });
    expect(sent[0]).toMatchObject({ from: env.SUPPORT_FROM_EMAIL, replyTo: "support@toprot.org", to: "ann@x.org", subject: "Re: Login", headers: { "In-Reply-To": "<in2@x>" } });
    expect(sent[0].text).toMatch(/^Thanks!\n\nOn .* wrote:\n> Line one/);
  });

  it("records a refused send as failed and does not report it as sent", async () => {
    const { calls, rpc } = fakeRpc();
    const send = (async () => ({ status: "failed", error: "Resend responded 422" }) as EmailResult) as typeof sendEmail;
    const out = await sendSupportEmail(rpc, { thread: "t1", to: null, subject: null, body: "x", ip: null }, { env, send });
    expect(out.status).toBe("failed");
    expect(calls[1].args).toEqual({ p_message: "m1", p_status: "failed", p_provider_id: null, p_error: "Resend responded 422" });
  });

  it("refuses before recording anything when no sender is configured", async () => {
    const { calls, rpc } = fakeRpc();
    await expect(sendSupportEmail(rpc, { thread: "t1", to: null, subject: null, body: "x", ip: null }, { env: {} })).rejects.toBeInstanceOf(SupportNotConfigured);
    expect(calls).toEqual([]);
  });

  it("passes sender, reply-to and headers through to Resend", async () => {
    let body: Record<string, unknown> = {};
    const fetcher = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response(JSON.stringify({ id: "re_2" }), { status: 200 }); }) as unknown as typeof fetch;
    const r = await sendEmail({ to: "a@b.co", subject: "s", text: "t", from: "S <s@toprot.org>", replyTo: "s@toprot.org", headers: { "In-Reply-To": "<x@y>" } }, { env: { RESEND_API_KEY: "k" }, fetch: fetcher });
    expect(r).toEqual({ status: "provider_accepted", id: "re_2" });
    expect(body).toMatchObject({ from: "S <s@toprot.org>", reply_to: "s@toprot.org", headers: { "In-Reply-To": "<x@y>" } });
  });
});
