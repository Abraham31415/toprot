import { beforeEach, describe, expect, it, vi } from "vitest";
import { assistantPath } from "@/lib/assistant/free-question";
import { newProjectPath } from "@/lib/protocol/start-title";

// A study title or a question typed on a public page is saved with the new account, so it is still there when the confirmation email is
// opened in a browser that never saw it.
const state = { meta: {} as Record<string, unknown>, cookies: new Map<string, string>(), updates: [] as unknown[], down: false };

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (state.cookies.has(name) ? { value: state.cookies.get(name) } : undefined),
    has: (name: string) => state.cookies.has(name),
    set: (name: string, value: string) => { state.cookies.set(name, value); },
    delete: (name: string) => { state.cookies.delete(name); },
  }),
}));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/app-origin", () => ({ appOrigin: async () => "https://www.toprot.org" }));
vi.mock("@/lib/analytics/attribution", () => ({ recordSignupAttribution: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signUp: async ({ options }: { options: { data: Record<string, unknown> } }) => {
        state.meta = options.data;
        return { data: { user: { id: "u1", identities: [{}] } }, error: null };
      },
      getUser: async () => {
        if (state.down) throw new Error("unreachable");
        return { data: { user: { id: "u1", user_metadata: state.meta } } };
      },
      updateUser: async (changes: { data: Record<string, unknown> }) => {
        state.updates.push(changes);
        state.meta = { ...state.meta, ...changes.data };
        return { error: null };
      },
    },
  }),
}));

const signUp = async (next?: string) => {
  const { registerUser } = await import("@/app/register/actions");
  const form = new FormData();
  for (const [k, v] of Object.entries({ role: "student", full_name: "Ann", email: "ann@example.org", password: "long-enough", ...(next && { next }) })) form.set(k, v);
  await registerUser(undefined, form);
};
const confirm = async () => (await import("@/app/auth/actions")).takeReturnPath();
const anotherDevice = () => state.cookies.clear();

const title = newProjectPath("Anaemia in pregnancy at a district hospital");
const question = assistantPath("What causes neonatal sepsis?");
const invite = `/invite/${"a".repeat(64)}`;

describe("typed text after sign-up", () => {
  beforeEach(() => { state.meta = {}; state.cookies.clear(); state.updates = []; state.down = false; });

  it("follows the person to another device, once", async () => {
    for (const path of [title, question]) {
      await signUp(path);
      anotherDevice();
      expect(await confirm(), path).toBe(path);
      expect(await confirm(), path).toBeNull();
    }
  });

  it("is taken off the account even when this browser already knows where to go", async () => {
    await signUp(title);
    expect(await confirm()).toBe(title);
    expect(state.updates).toEqual([{ data: { return_to: null } }]);
  });

  it("saves nothing else on the account", async () => {
    for (const next of [invite, "/dashboard", "/literature?keywords=cataract", undefined]) {
      await signUp(next);
      expect(state.meta, next).toEqual({ role: "student", full_name: "Ann", institution: null });
    }
    anotherDevice();
    expect(await confirm()).toBeNull();
    expect(state.updates).toEqual([]);
  });

  it("ignores anything on the account that is not one of the two screens", async () => {
    for (const bad of ["https://evil.test", "//evil.test", "/account", 7]) {
      state.meta = { return_to: bad };
      expect(await confirm(), String(bad)).toBeNull();
    }
  });

  it("still uses this browser's cookie when the account cannot be read", async () => {
    await signUp(title);
    state.down = true;
    expect(await confirm()).toBe(title);
  });
});
