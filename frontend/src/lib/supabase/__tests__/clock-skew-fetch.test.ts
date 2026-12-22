import { describe, expect, it } from "vitest";
import { clockSkewFetch } from "../clock-skew-fetch";

const skew = () => new Response(JSON.stringify({ code: "PGRST303", message: "JWT issued at future" }), { status: 401 });
const ok = () => new Response("[]", { status: 200 });

function fake(answers: (() => Response)[]) {
  let calls = 0;
  const f = (async () => answers[Math.min(calls++, answers.length - 1)]()) as unknown as typeof fetch;
  return { f, calls: () => calls };
}

describe("clockSkewFetch", () => {
  it("retries a JWT-issued-at-future rejection and returns the later answer", async () => {
    const { f, calls } = fake([skew, skew, ok]);
    const res = await clockSkewFetch(f, [1, 1, 1])("https://x.supabase.co/rest/v1/plans");
    expect(res.status).toBe(200);
    expect(calls()).toBe(3);
  });
  it("gives up after three retries and passes the rejection on", async () => {
    const { f, calls } = fake([skew]);
    const res = await clockSkewFetch(f, [1, 1, 1])("https://x.supabase.co/rest/v1/plans");
    expect(res.status).toBe(401);
    expect(calls()).toBe(4);
  });
  it("does not retry any other error", async () => {
    const { f, calls } = fake([() => new Response(JSON.stringify({ code: "PGRST301", message: "JWT expired" }), { status: 401 })]);
    expect((await clockSkewFetch(f, [1, 1, 1])("https://x")).status).toBe(401);
    expect(calls()).toBe(1);
  });
});
