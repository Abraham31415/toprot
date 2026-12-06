import { describe, expect, it } from "vitest";
import type { BatchResult, EmailMessage } from "@/lib/email/send";
import { sendEmailBatch } from "@/lib/email/send";
import { broadcastHeaders, broadcastSender, broadcastText, firstName } from "../compose";
import { dispatchBroadcasts } from "../dispatch";

const SITE = "https://www.toprot.org";
const TOKEN = "a".repeat(64);
const env = { SUPPORT_FROM_EMAIL: "ToProt Support <support@toprot.org>", BROADCAST_FROM_EMAIL: "ToProt <hello@toprot.org>", RESEND_API_KEY: "re_x" };

describe("group email text", () => {
  it("sends from BROADCAST_FROM_EMAIL with replies to the support address, falling back to SUPPORT_FROM_EMAIL", () => {
    expect(broadcastSender(env)).toEqual({ from: "ToProt <hello@toprot.org>", replyTo: "support@toprot.org" });
    expect(broadcastSender({ SUPPORT_FROM_EMAIL: env.SUPPORT_FROM_EMAIL })).toEqual({ from: env.SUPPORT_FROM_EMAIL, replyTo: "support@toprot.org" });
    expect(broadcastSender({ BROADCAST_FROM_EMAIL: "nonsense" })).toBeNull();
  });

  it("fills in the first name, and says why the person gets it", () => {
    expect(firstName("Ann Lee")).toBe("Ann");
    expect(firstName("  ")).toBe("there");
    expect(firstName("<script>")).toBe("Script");
    const news = broadcastText({ body: "Hi {first_name},\r\n\r\nNews.", kind: "news", name: "Ann Lee", token: TOKEN }, SITE);
    expect(news).toBe(`Hi Ann,\n\nNews.\n\n--\nYou get this because you have a ToProt account and receive product news.\nUnsubscribe: ${SITE}/unsubscribe/${TOKEN}`);
    const service = broadcastText({ body: "Hi {first_name}, downtime tonight.", kind: "service", name: null, token: TOKEN }, SITE);
    expect(service).toMatch(/^Hi there, downtime tonight\.\n\n--\nThis is a service message/);
    expect(service).not.toMatch(/unsubscribe/i);
    expect(broadcastText({ body: "x", kind: "news", name: null, token: null }, SITE)).toMatch(/each person's own link/);
  });

  it("writes a first name typed all in capitals or all in small letters with one capital, and keeps a name's own capitals", () => {
    expect(firstName("NDUHUKIRE ABRAHAM")).toBe("Nduhukire");
    expect(firstName("ann lee")).toBe("Ann");
    expect(firstName("JEAN-PAUL Sartre")).toBe("Jean-Paul");
    expect(firstName("o'neil")).toBe("O'Neil");
    expect(firstName("ÉLODIE")).toBe("Élodie");
    expect(firstName("McDonald")).toBe("McDonald");
    expect(firstName("DeShawn")).toBe("DeShawn");
    expect(firstName("A")).toBe("A");
    expect(firstName("李")).toBe("李");
    expect(broadcastText({ body: "Hi {first_name},", kind: "service", name: "NDUHUKIRE ABRAHAM", token: TOKEN }, SITE)).toMatch(/^Hi Nduhukire,/);
  });

  it("adds one-click unsubscribe headers to product news only", () => {
    expect(broadcastHeaders("news", TOKEN, SITE)).toEqual({ "List-Unsubscribe": `<${SITE}/api/unsubscribe/${TOKEN}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(broadcastHeaders("service", TOKEN, SITE)).toEqual({});
    expect(broadcastHeaders("news", null, SITE)).toEqual({});
  });
});

describe("Resend batch sending", () => {
  const fetcher = (status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}) =>
    (async (url: string, init: RequestInit) => { seen.url = url; seen.init = init; return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  const msgs: EmailMessage[] = [
    { to: "a@x.org", subject: "S", text: "T", from: "ToProt <hello@toprot.org>", replyTo: "support@toprot.org", headers: { "List-Unsubscribe": "<u>" } },
    { to: "b@x.org", subject: "S", text: "T", from: "ToProt <hello@toprot.org>" },
  ];

  it("sends one email per person, with the idempotency key, and returns the ids in order", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const r = await sendEmailBatch(msgs, { idempotencyKey: "k1" }, { env: { RESEND_API_KEY: "k" }, fetch: fetcher(200, { data: [{ id: "id-a" }, { id: "id-b" }] }, seen) });
    expect(r).toEqual({ status: "provider_accepted", ids: ["id-a", "id-b"] });
    expect(seen.url).toBe("https://api.resend.com/emails/batch");
    expect((seen.init!.headers as Record<string, string>)["Idempotency-Key"]).toBe("k1");
    const body = JSON.parse(String(seen.init!.body));
    expect(body).toEqual([
      { from: "ToProt <hello@toprot.org>", to: ["a@x.org"], subject: "S", text: "T", reply_to: "support@toprot.org", headers: { "List-Unsubscribe": "<u>" } },
      { from: "ToProt <hello@toprot.org>", to: ["b@x.org"], subject: "S", text: "T" },
    ]);
  });

  it("says whether a refusal may be retried", async () => {
    expect(await sendEmailBatch(msgs, {}, { env: { RESEND_API_KEY: "k" }, fetch: fetcher(429, {}) })).toMatchObject({ status: "failed", retryable: true });
    expect(await sendEmailBatch(msgs, {}, { env: { RESEND_API_KEY: "k" }, fetch: fetcher(503, {}) })).toMatchObject({ status: "failed", retryable: true });
    expect(await sendEmailBatch(msgs, {}, { env: { RESEND_API_KEY: "k" }, fetch: fetcher(422, {}) })).toMatchObject({ status: "failed", retryable: false });
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await sendEmailBatch(msgs, {}, { env: { RESEND_API_KEY: "k" }, fetch: down })).toMatchObject({ status: "failed", retryable: true });
    expect(await sendEmailBatch(msgs, {}, { env: {} })).toMatchObject({ status: "not_configured" });
    expect(await sendEmailBatch(Array(101).fill(msgs[0]), {}, { env: { RESEND_API_KEY: "k" } })).toMatchObject({ status: "failed", retryable: false });
  });
});

describe("dispatching group email", () => {
  function fakeDb(n: number) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const recipients = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, broadcast_id: "b1", email: `p${i}@x.org`, name: i === 0 ? "Ann Lee" : null, token: TOKEN }));
    const db = {
      calls,
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        calls.push({ fn, args });
        if (fn === "broadcast_claim") return { data: { recipients, broadcasts: { b1: { subject: "News", body: "Hi {first_name}", kind: "news" } }, quota_left: 0 }, error: null };
        return { data: null, error: null };
      },
    };
    return db;
  }
  const results = (db: ReturnType<typeof fakeDb>) => db.calls.filter((c) => c.fn === "broadcast_finish").flatMap((c) => c.args.p_results as { id: string; status: string }[]);

  it("builds each person's own email, sends in batches of 50 and records every answer", async () => {
    const db = fakeDb(120);
    const batches: EmailMessage[][] = [];
    const keys: string[] = [];
    const send = (async (m: EmailMessage[], o: { idempotencyKey?: string }) => { batches.push(m); keys.push(o.idempotencyKey!); return { status: "provider_accepted", ids: m.map((_, i) => `id${i}`) } as BatchResult; }) as typeof sendEmailBatch;
    const out = await dispatchBroadcasts(db, { env, send, site: SITE });
    expect(out).toEqual({ claimed: 120, sent: 120, failed: 0, retry: 0, notConfigured: false });
    expect(batches.map((b) => b.length)).toEqual([50, 50, 20]);
    expect(new Set(keys).size).toBe(3);
    expect(batches[0][0]).toMatchObject({ from: "ToProt <hello@toprot.org>", replyTo: "support@toprot.org", to: "p0@x.org", subject: "News", headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
    expect(batches[0][0].text).toMatch(/^Hi Ann\n/);
    expect(batches[0][1].text).toMatch(/^Hi there\n/);
    expect(results(db).every((r) => r.status === "sent")).toBe(true);
  });

  it("puts everyone back when the provider is busy, and fails a batch the provider refused outright", async () => {
    const busy = fakeDb(120);
    const sendBusy = (async () => ({ status: "failed", error: "Resend responded 429", retryable: true }) as BatchResult) as typeof sendEmailBatch;
    expect(await dispatchBroadcasts(busy, { env, send: sendBusy, site: SITE })).toMatchObject({ sent: 0, failed: 0, retry: 120 });
    expect(results(busy).filter((r) => r.status === "retry")).toHaveLength(120);

    const refused = fakeDb(60);
    let call = 0;
    const sendRefused = (async (m: EmailMessage[]) => (++call === 1 ? { status: "failed", error: "Resend responded 422", retryable: false } : { status: "provider_accepted", ids: m.map(() => "x") }) as BatchResult) as typeof sendEmailBatch;
    expect(await dispatchBroadcasts(refused, { env, send: sendRefused, site: SITE })).toMatchObject({ sent: 10, failed: 50, retry: 0 });
  });

  it("claims nobody while sending is not set up", async () => {
    const db = fakeDb(3);
    expect(await dispatchBroadcasts(db, { env: { SUPPORT_FROM_EMAIL: env.SUPPORT_FROM_EMAIL }, site: SITE })).toMatchObject({ notConfigured: true, claimed: 0 });
    expect(db.calls).toEqual([]);
  });
});
