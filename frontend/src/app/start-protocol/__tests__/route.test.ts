import { beforeEach, describe, expect, it, vi } from "vitest";
import { safeNext } from "@/lib/collab/next-path";
import { GET } from "../route";

const getUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
const go = async (title: string | null) => {
  const res = await GET(new Request(`https://www.toprot.org/start-protocol${title === null ? "" : `?${new URLSearchParams({ title })}`}`));
  // The address comes without a host; the browser reads it against the one it is on.
  expect(res.headers.get("location")).toMatch(/^\/(?!\/)/);
  return { res, to: new URL(res.headers.get("location")!, "https://www.toprot.org") };
};
const TITLE = "Anaemia in pregnancy & birth weight at a district hospital";

beforeEach(() => { getUser.mockReset().mockResolvedValue({ data: { user: null } }); });

describe("GET /start-protocol", () => {
  it("sends a visitor to sign up, and the title survives as the page to come back to", async () => {
    const { res, to } = await go(TITLE);
    expect(res.status).toBe(303);
    expect([to.origin, to.pathname]).toEqual(["https://www.toprot.org", "/register"]);
    const next = safeNext(to.searchParams.get("next"))!;
    expect(new URL(next, to.origin).pathname).toBe("/dashboard");
    expect(new URL(next, to.origin).searchParams.get("title")).toBe(TITLE);
  });
  it("opens the new project form at once for someone signed in", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    const { to } = await go(TITLE);
    expect([to.pathname, to.searchParams.get("title")]).toEqual(["/dashboard", TITLE]);
  });
  it("goes back to the page when nothing was typed", async () => {
    for (const title of [null, "", "  \n "]) expect((await go(title)).to.pathname).toBe("/features/protocol-builder");
  });
});
