import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentProfile = vi.fn();
vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: () => getCurrentProfile() }));
vi.mock("@/components/app/app-frame", () => ({ AppFrame: function AppFrame() { return null; } }));
vi.mock("@/components/app/in-app-shell", () => ({ InAppShell: function InAppShell() { return null; } }));

import { SignedInFrame } from "../signed-in-frame";
import { AppFrame } from "../app-frame";

const page = "page" as unknown as React.ReactNode;

describe("SignedInFrame", () => {
  beforeEach(() => getCurrentProfile.mockReset());

  it("leaves the public page alone for a signed-out visitor", async () => {
    getCurrentProfile.mockResolvedValue(null);
    const out = (await SignedInFrame({ children: page })) as { props: { children: unknown } };
    expect(out.props.children).toBe(page);
  });

  it("leaves the public page alone for an account that has not picked a role yet", async () => {
    getCurrentProfile.mockResolvedValue({ id: "u1", role: null });
    const out = (await SignedInFrame({ children: page })) as { props: { children: unknown } };
    expect(out.props.children).toBe(page);
  });

  it("puts a signed-in account inside the app shell so the sidebar stays", async () => {
    getCurrentProfile.mockResolvedValue({ id: "u1", role: "student" });
    const out = (await SignedInFrame({ children: page })) as { type: unknown };
    expect(out.type).toBe(AppFrame);
  });
});
