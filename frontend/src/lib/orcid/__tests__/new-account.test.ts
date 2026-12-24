import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createOrcidAccount } from "../new-account";
import { isPlaceholderEmail, placeholderEmail } from "@/lib/auth/no-email";

const ID = "0000-0002-1825-0097";
const record = (emails: unknown[] = []) => ({ person: { name: { "given-names": { value: "Josiah" }, "family-name": { value: "Carberry" } }, emails: { email: emails } } });

function admin(opts: { createError?: string; linkTaken?: boolean } = {}) {
  const createUser = vi.fn(async (_a: unknown) => (opts.createError ? { data: { user: null }, error: { message: opts.createError } } : { data: { user: { id: "u1" } }, error: null }));
  const deleteUser = vi.fn(async () => ({ error: null }));
  const db = {
    auth: { admin: { createUser, deleteUser } },
    from: () => ({
      select: () => ({ eq: () => ({ neq: () => ({ maybeSingle: async () => ({ data: opts.linkTaken ? { id: "other" } : null }) }) }) }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  };
  return { db: db as unknown as SupabaseClient, createUser, deleteUser };
}

describe("an account made with ORCID", () => {
  it("uses a verified public email from ORCID and the ORCID name", async () => {
    const a = admin();
    const r = await createOrcidAccount(a.db, ID, null, async () => record([{ email: "J@Brown.edu", verified: true, visibility: "public" }]));
    expect(r).toEqual({ userId: "u1", needsEmail: false });
    expect(a.createUser).toHaveBeenCalledWith({ email: "j@brown.edu", email_confirm: true, user_metadata: { full_name: "Josiah Carberry", orcid_signup: true } });
  });
  it("starts without an email when ORCID shows no verified one, and never uses an unverified one", async () => {
    const a = admin();
    const r = await createOrcidAccount(a.db, ID, "From sign-in", async () => record([{ email: "x@y.org", verified: false }]));
    expect(r).toEqual({ userId: "u1", needsEmail: true });
    const arg = a.createUser.mock.calls[0][0] as { email: string };
    expect(arg.email).toBe(placeholderEmail(ID));
    expect(isPlaceholderEmail(arg.email)).toBe(true);
  });
  it("keeps going with the sign-in name when ORCID cannot be read", async () => {
    const a = admin();
    await createOrcidAccount(a.db, ID, "From sign-in", async () => { throw new Error("down"); });
    expect(a.createUser.mock.calls[0][0]).toMatchObject({ user_metadata: { full_name: "From sign-in" } });
  });
  it("reports an ORCID email that already has an account, so they log in instead", async () => {
    const a = admin({ createError: "A user with this email address has already been registered" });
    expect(await createOrcidAccount(a.db, ID, null, async () => record([{ email: "j@brown.edu", verified: true }]))).toBe("email_taken");
  });
  it("removes the new account again if the iD turns out to be taken", async () => {
    const a = admin({ linkTaken: true });
    expect(await createOrcidAccount(a.db, ID, null, async () => null)).toBeNull();
    expect(a.deleteUser).toHaveBeenCalledWith("u1");
  });
});
