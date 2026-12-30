import { describe, expect, it } from "vitest";
import type { BatchResult, EmailMessage } from "@/lib/email/send";
import type { sendEmailBatch } from "@/lib/email/send";
import { dispatchLifecycle } from "../dispatch";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { lifecycleValues, longDate, renderLifecycle, sampleVars, unknownPlaceholders } from "../render";
import { BILLING_EMAILS, billingSender, lifecycleSender } from "../sender";

const SITE = "https://www.toprot.org";
const TOKEN = "c".repeat(64);
const globals = { free_projects: 3, intro_credits: 150, pro_projects: 25, pro_credits: 2000, team_credits: 9000, pro_price: 7.99, team_price: 29.99, seat_price: 6, pack_months: 12 };
const env = { SUPPORT_FROM_EMAIL: "ToProt Support <support@toprot.org>", BROADCAST_FROM_EMAIL: "ToProt <hello@toprot.org>", RESEND_API_KEY: "re_x" };

describe("automatic email wording", () => {
  it("turns the database's facts into words", () => {
    const v = lifecycleValues({ credits_mcr: 25_400, project_id: "p1", project_title: " Study ", expiry_date: "2026-12-20T10:00:00Z", purchased_mcr: 1_500_000, purchased_until: "2027-06-01T00:00:00Z" }, globals, SITE);
    expect(v).toMatchObject({
      credits_left: "25", credits: "25", project_link: `${SITE}/studies/p1`, project_title: "Study", expiry_date: "20 December 2026",
      pro_price: "$7.99", seat_price: "$6", team_credits: "9,000", purchased_credits_line: "Your 1,500 purchased AI credits stay usable until 1 June 2027.",
    });
    expect(lifecycleValues({ purchased_mcr: 0 }, globals, SITE).purchased_credits_line).toBe("");
    expect(longDate("nonsense")).toBe("");
  });

  it("leaves out a line whose placeholder has no value, and adds the right footer", () => {
    const body = "Hi {first_name},\n\nIt's been a while.\n\n{project_title} is where you left it: {project_link}\n\nJust reply.";
    const none = renderLifecycle({ subject: "Your work, {first_name}", body, kind: "news", name: "Ann Lee", token: TOKEN, vars: {}, globals }, SITE);
    expect(none.subject).toBe("Your work, Ann");
    expect(none.text).toBe(`Hi Ann,\n\nIt's been a while.\n\nJust reply.\n\n--\nYou get this because you have a ToProt account and receive product news.\nUnsubscribe: ${SITE}/unsubscribe/${TOKEN}`);
    const some = renderLifecycle({ subject: "x", body, kind: "service", name: null, token: TOKEN, vars: { project_title: "Malaria", project_id: "p9" }, globals }, SITE);
    expect(some.text).toMatch(/^Hi there,\n\nIt's been a while\.\n\nMalaria is where you left it: https:\/\/www\.toprot\.org\/studies\/p9\n\nJust reply\.\n\n--\nThis is a service message/);
  });

  it("refuses placeholders an email cannot fill", () => {
    expect(unknownPlaceholders("welcome", "Hi {first_name}", "{free_projects} at {site}")).toEqual([]);
    expect(unknownPlaceholders("welcome", "{credits_left} and {nope}")).toEqual(["credits_left", "nope"]);
  });

  it("writes the product's name as ToProt in the plan's name from the database", () => {
    expect(lifecycleValues({ plan_name: "Toprot Pro" }, globals, SITE).plan_name).toBe("ToProt Pro");
    expect(lifecycleValues({ plan_name: "your plan" }, globals, SITE).plan_name).toBe("your plan");
  });

  it("has made-up facts for previews that fill every placeholder", () => {
    const v = lifecycleValues(sampleVars(SITE), globals, SITE);
    for (const [k, val] of Object.entries(v)) expect(val, k).not.toBe("");
  });
});

describe("sending automatic email", () => {
  function fakeDb(n: number) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const sends = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, key: i % 2 ? "welcome" : "free_credits_low", email: `p${i}@x.org`, name: i === 0 ? "Ann Lee" : null, token: TOKEN,
      kind: i % 2 ? "service" : "news", subject: "Hello {first_name}", body: "Hi {first_name}, you have {credits_left} left.", vars: { credits_mcr: 12_000 } }));
    return { calls, rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push({ fn, args });
      if (fn === "lifecycle_claim") return { data: { sends, globals }, error: null };
      return { data: null, error: null };
    } };
  }
  const results = (db: ReturnType<typeof fakeDb>) => db.calls.filter((c) => c.fn === "lifecycle_finish").flatMap((c) => c.args.p_results as { id: string; status: string }[]);

  it("builds each person's email and records every answer", async () => {
    const db = fakeDb(60);
    const batches: EmailMessage[][] = [];
    const send = (async (m: EmailMessage[]) => { batches.push(m); return { status: "provider_accepted", ids: m.map((_, i) => `id${i}`) } as BatchResult; }) as typeof sendEmailBatch;
    const out = await dispatchLifecycle(db, { env, send, site: SITE }, { user: "u1" });
    expect(db.calls[0]).toEqual({ fn: "lifecycle_claim", args: { p_limit: 50, p_user: "u1" } });
    expect(out).toMatchObject({ claimed: 60, sent: 60, failed: 0, retry: 0, byEmail: { welcome: 30, free_credits_low: 30 } });
    expect(batches.map((b) => b.length)).toEqual([50, 10]);
    expect(batches[0][0]).toMatchObject({ from: "ToProt <hello@toprot.org>", replyTo: "support@toprot.org", to: "p0@x.org", subject: "Hello Ann", headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
    expect(batches[0][0].text).toMatch(/^Hi Ann, you have 12 left\./);
    expect(batches[0][1].headers).toEqual({});
    expect(results(db).every((r) => r.status === "sent")).toBe(true);
  });

  it("sends billing emails from billing@ and the rest from the group email sender", async () => {
    const db = fakeDb(2);
    const claim = db.rpc;
    db.rpc = async (fn: string, args: Record<string, unknown> = {}) => {
      const r = await claim(fn, args);
      if (fn === "lifecycle_claim") {
        const d = r.data as { sends: { key: string; kind: string }[] };
        d.sends[0].key = "credits_bought"; d.sends[0].kind = "service";
      }
      return r;
    };
    const batches: EmailMessage[][] = [];
    const send = (async (m: EmailMessage[]) => { batches.push(m); return { status: "provider_accepted", ids: m.map(() => null) } as BatchResult; }) as typeof sendEmailBatch;
    await dispatchLifecycle(db, { env, send, site: SITE });
    expect(batches[0][0]).toMatchObject({ from: "ToProt Billing <billing@toprot.org>", replyTo: "billing@toprot.org" });
    expect(batches[0][1]).toMatchObject({ from: "ToProt <hello@toprot.org>", replyTo: "support@toprot.org" });
  });

  it("gives the claims back when the provider is busy, and claims nothing when sending is not set up", async () => {
    const db = fakeDb(70);
    const busy = (async () => ({ status: "failed", error: "Resend responded 429", retryable: true }) as BatchResult) as typeof sendEmailBatch;
    expect(await dispatchLifecycle(db, { env, send: busy, site: SITE })).toMatchObject({ sent: 0, retry: 70 });
    expect(results(db).filter((r) => r.status === "retry")).toHaveLength(70);
    const off = fakeDb(2);
    expect(await dispatchLifecycle(off, { env: { SUPPORT_FROM_EMAIL: env.SUPPORT_FROM_EMAIL }, site: SITE })).toMatchObject({ notConfigured: true, claimed: 0 });
    expect(off.calls).toEqual([]);
  });
});

describe("who automatic email comes from", () => {
  it("lists exactly the emails in the database's billing group", () => {
    const dir = join(__dirname, "../../../../../supabase/migrations");
    const keys = new Set<string>();
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql"))) {
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(/^\('(\w+)', '(?:[^']|'')*', '(?:[^']|'')*', '(?:service|news)', 'billing'/gm)) keys.add(m[1]);
    }
    expect([...keys].sort()).toEqual([...BILLING_EMAILS].sort());
  });

  it("builds the billing sender from the support address, or takes BILLING_FROM_EMAIL", () => {
    const support = { SUPPORT_FROM_EMAIL: "ToProt Support <support@toprot.org>" };
    expect(billingSender(support)).toEqual({ from: "ToProt Billing <billing@toprot.org>", replyTo: "billing@toprot.org" });
    expect(billingSender({ ...support, BILLING_FROM_EMAIL: "Accounts <accounts@toprot.org>" })).toEqual({ from: "Accounts <accounts@toprot.org>", replyTo: "accounts@toprot.org" });
    expect(billingSender({})).toBeNull();
    // billing left out of the mailboxes: billing emails fall back to the group email sender.
    expect(lifecycleSender("plan_ended", { ...support, SUPPORT_MAILBOXES: "support,hello" })).toEqual({ from: "ToProt Support <support@toprot.org>", replyTo: "support@toprot.org" });
    expect(lifecycleSender("welcome", env)).toEqual({ from: "ToProt <hello@toprot.org>", replyTo: "support@toprot.org" });
    expect(lifecycleSender("credits_bought", env)).toEqual({ from: "ToProt Billing <billing@toprot.org>", replyTo: "billing@toprot.org" });
  });
});
