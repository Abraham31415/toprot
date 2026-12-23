import { beforeEach, describe, expect, it, vi } from "vitest";

// Uploads and saved versions near the storage limits: the exact edge is allowed, one byte more is refused, for the project and the account.
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const { storageVerdict } = await import("../server");

const MB = 1048576, GB = 1073741824;
const free = { max_project_storage_bytes: 25 * MB, max_account_storage_bytes: 250 * MB };
const team = { max_project_storage_bytes: 1 * GB, max_account_storage_bytes: 50 * GB };

describe("storageVerdict", () => {
  it("allows a version that fills the project exactly, and refuses one byte more", () => {
    expect(storageVerdict({ scope: "personal", project_bytes: 20 * MB, account_bytes: 20 * MB }, free, 5 * MB)).toBeNull();
    expect(storageVerdict({ scope: "personal", project_bytes: 20 * MB, account_bytes: 20 * MB }, free, 5 * MB + 1)).toMatch(/This project's Data Studio storage is full \(20 MB of 25 MB\)/);
  });
  it("refuses when the account total would pass its cap, even with room in the project", () => {
    expect(storageVerdict({ scope: "personal", project_bytes: 1 * MB, account_bytes: 249 * MB }, free, 1 * MB)).toBeNull();
    expect(storageVerdict({ scope: "personal", project_bytes: 1 * MB, account_bytes: 249 * MB }, free, 1 * MB + 1)).toMatch(/Your account's storage is full \(249 MB of 250 MB across all projects, counting datasets, documents and collected responses\)/);
  });
  it("names the team's shared total for team projects, in GB", () => {
    expect(storageVerdict({ scope: "team", project_bytes: 0, account_bytes: 50 * GB - 10 }, team, 11)).toMatch(/Your team's storage is full \(50\.0 GB of 50 GB/);
  });
  it("refuses any upload once storage is already full", () => {
    expect(storageVerdict({ scope: "personal", project_bytes: 0, account_bytes: 250 * MB }, free, 1)).toMatch(/account's/);
  });
});

describe("combineDatasets", () => {
  const state = vi.hoisted(() => ({ canCombine: false, loaded: 0 }));
  beforeEach(() => { state.loaded = 0; vi.spyOn(console, "error").mockImplementation(() => {}); });
  vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
  vi.mock("@/lib/collab/access", () => ({ requireProject: async () => ({ ok: true, userId: "u1", role: "owner", supabase: {} }) }));
  vi.mock("@/lib/datastudio/server", async (orig) => ({
    ...(await orig<typeof import("../server")>()),
    projectLimits: async () => ({ plan: state.canCombine ? "pro" : "free", can_combine: state.canCombine }),
    getVersion: async () => { state.loaded++; throw new Error("stop"); },
  }));

  it("is refused on the server for plans without merge and append, before any data is read", async () => {
    const { combineDatasets } = await import("@/app/studies/[id]/data/actions");
    const S = "11111111-1111-4111-8111-111111111111";
    const r = await combineDatasets(S, "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333", "append", []);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/Pro and above/) });
    expect(state.loaded).toBe(0);
    state.canCombine = true;
    await combineDatasets(S, "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333", "left", ["id"]);
    expect(state.loaded).toBe(1);
  });
});
