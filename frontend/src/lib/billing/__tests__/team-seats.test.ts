import { describe, expect, it, vi } from "vitest";
import type { DodoConfig } from "../dodo";
import { syncDueTeamSeats, syncTeamSeats } from "../team-seats";

const CFG: DodoConfig = { apiKey: "dodo_test_abc123", webhookSecret: "whsec_x", baseUrl: "https://test.dodopayments.com", mode: "test", liveEnabled: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchOf = (...responses: Response[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return responses[Math.min(calls.length - 1, responses.length - 1)].clone();
  }) as unknown as typeof fetch;
  return { f, calls };
};
const TEAM = "11111111-aaaa-bbbb-cccc-222222222222";
const row = (extra: number) => ({ team_id: TEAM, provider_subscription_id: "sub_t", extra_seats: extra });
const sub = (addons: unknown[], product = "pdt_team") => json({ subscription_id: "sub_t", status: "active", product_id: product, addons });

function fakeDb(opts: { products?: Record<string, string | null>; due?: unknown[]; dueError?: boolean } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const products = opts.products ?? { plan: "pdt_team", addon: "adn_seat" };
  const db = {
    calls,
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push({ fn, args });
      if (fn === "team_seat_sync_due") return opts.dueError ? { data: null, error: { message: "x" } } : { data: opts.due ?? [], error: null };
      return { data: true, error: null };
    },
    from: () => ({
      select: () => {
        let kind = "";
        const q: Record<string, unknown> = {};
        q.eq = (col: string, val: string) => { if (col === "kind") kind = val; return q; };
        q.maybeSingle = async () => ({ data: products[kind] ? { product_id: products[kind] } : null });
        return q;
      },
    }),
  };
  return db as unknown as Parameters<typeof syncTeamSeats>[0] & { calls: typeof calls };
}

describe("syncTeamSeats", () => {
  it("sets the seat add-on to the target without charging, keeps other add-ons, and records that Dodo is in step", async () => {
    const db = fakeDb();
    const { f, calls } = fetchOf(sub([{ addon_id: "adn_seat", quantity: 1 }, { addon_id: "adn_other", quantity: 2 }]), json({}));
    expect(await syncTeamSeats(db, CFG, row(3), f)).toBe("synced");
    expect(calls[1].url).toBe("https://test.dodopayments.com/subscriptions/sub_t/change-plan");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      product_id: "pdt_team", quantity: 1, proration_billing_mode: "do_not_bill", effective_at: "immediately",
      addons: [{ addon_id: "adn_other", quantity: 2 }, { addon_id: "adn_seat", quantity: 3 }],
    });
    expect(db.calls).toEqual([{ fn: "team_seat_sync_done", args: { p_team: TEAM, p_provider_subscription_id: "sub_t", p_extra: 3 } }]);
  });
  it("removes the seat add-on when the target is the base seats", async () => {
    const { f, calls } = fetchOf(sub([{ addon_id: "adn_seat", quantity: 2 }]), json({}));
    expect(await syncTeamSeats(fakeDb(), CFG, row(0), f)).toBe("synced");
    expect(JSON.parse(String(calls[1].init.body)).addons).toEqual([]);
  });
  it("changes nothing at Dodo when it already carries the target, and still clears the flag", async () => {
    const db = fakeDb();
    const { f, calls } = fetchOf(sub([{ addon_id: "adn_seat", quantity: 2 }]));
    expect(await syncTeamSeats(db, CFG, row(2), f)).toBe("already_in_step");
    expect(calls).toHaveLength(1);
    expect(db.calls.map((c) => c.fn)).toEqual(["team_seat_sync_done"]);
  });
  it("never touches a subscription to another product", async () => {
    const db = fakeDb();
    const { f, calls } = fetchOf(sub([], "pdt_pro"));
    await expect(syncTeamSeats(db, CFG, row(2), f)).rejects.toMatchObject({ retryable: false });
    expect(calls).toHaveLength(1);
    expect(db.calls).toHaveLength(0);
  });
  it("does nothing until the Teams product and the seat add-on are both mapped", async () => {
    const { f, calls } = fetchOf(sub([]));
    expect(await syncTeamSeats(fakeDb({ products: { plan: "pdt_team", addon: null } }), CFG, row(2), f)).toBe("not_configured");
    expect(calls).toHaveLength(0);
  });
});

describe("syncDueTeamSeats", () => {
  it("syncs every team the database lists and counts failures without throwing", async () => {
    const db = fakeDb({ due: [row(1), { ...row(2), provider_subscription_id: "sub_u" }] });
    const { f } = fetchOf(sub([{ addon_id: "adn_seat", quantity: 1 }]), json({ message: "down" }, 503));
    expect(await syncDueTeamSeats(db, CFG, {}, f)).toEqual({ synced: 1, failed: 1 });
    expect(db.calls[0]).toEqual({ fn: "team_seat_sync_due", args: { p_team: null, p_limit: 50 } });
  });
  it("reports a database failure as a failed run", async () => {
    expect(await syncDueTeamSeats(fakeDb({ dueError: true }), CFG)).toEqual({ synced: 0, failed: 1 });
  });
});
