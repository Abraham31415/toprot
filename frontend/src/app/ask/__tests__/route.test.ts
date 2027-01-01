import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeNext } from "@/lib/collab/next-path";
import { GET } from "../route";

const getUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
const go = async (q: string | null) => {
  const res = await GET(new Request(`https://www.toprot.org/ask${q === null ? "" : `?${new URLSearchParams({ q })}`}`));
  // The address comes without a host; the browser reads it against the one it is on.
  expect(res.headers.get("location")).toMatch(/^\/(?!\/)/);
  return { res, to: new URL(res.headers.get("location")!, "https://www.toprot.org") };
};
const Q = "Does community health worker follow-up improve tuberculosis treatment & completion?";

beforeEach(() => { getUser.mockReset().mockResolvedValue({ data: { user: null } }); });

describe("GET /ask", () => {
  it("sends a visitor to sign up, and the question survives as the page to come back to", async () => {
    const { res, to } = await go(Q);
    expect(res.status).toBe(303);
    expect([to.origin, to.pathname]).toEqual(["https://www.toprot.org", "/register"]);
    const next = safeNext(to.searchParams.get("next"))!;
    expect(new URL(next, to.origin).pathname).toBe("/assistant");
    expect(new URL(next, to.origin).searchParams.get("ask")).toBe(Q);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
  });
  it("opens the assistant at once for someone signed in", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    const { to } = await go(Q);
    expect([to.pathname, to.searchParams.get("ask")]).toEqual(["/assistant", Q]);
  });
  it("treats a session that cannot be read as signed out, and an empty question as a visit to the page", async () => {
    getUser.mockRejectedValue(new Error("down"));
    expect((await go(Q)).to.pathname).toBe("/register");
    for (const q of [null, "", "  \n "]) expect((await go(q)).to.pathname).toBe("/features/ai-assistant");
  });
  it("never leaves the site, whatever is typed", async () => {
    for (const q of ["//evil.example", "https://evil.example", "\\\\evil", "&next=https://evil.example"]) {
      const { to } = await go(q);
      expect(to.origin).toBe("https://www.toprot.org");
      expect(safeNext(to.searchParams.get("next"))).toMatch(/^\/assistant\?ask=/);
    }
  });
});
