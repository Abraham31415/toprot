import { describe, expect, it, vi } from "vitest";
import { orcidCallback, type CallbackDeps } from "../callback";
import { encodeState } from "../orcid";

const STATE = "s".repeat(40);
const ID = "0000-0002-1825-0097";
const deps = (over: Partial<CallbackDeps> = {}): CallbackDeps => ({
  currentUserId: vi.fn(async () => "me"),
  exchange: vi.fn(async () => ({ orcid: ID })),
  link: vi.fn(async () => "linked" as const),
  accountFor: vi.fn(async () => "acct-1"),
  signIn: vi.fn(async () => true),
  ...over,
});
const q = (o: Record<string, string>) => new URLSearchParams(o);

describe("ORCID callback: linking", () => {
  it("links the iD to the signed-in account when the state matches", async () => {
    const d = deps();
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "link"), d)).toBe("/account?orcid=linked");
    expect(d.link).toHaveBeenCalledWith("me", ID);
  });
  it("does nothing when the state does not match, the cookie is missing or ORCID reports an error", async () => {
    const d = deps();
    expect(await orcidCallback(q({ code: "c", state: "x".repeat(40) }), encodeState(STATE, "link"), d)).toBe("/account?orcid=error");
    expect(await orcidCallback(q({ code: "c", state: STATE }), undefined, d)).toBe("/account?orcid=error");
    expect(await orcidCallback(q({ error: "access_denied" }), encodeState(STATE, "link"), d)).toBe("/account?orcid=cancelled");
    expect(d.exchange).not.toHaveBeenCalled();
    expect(d.link).not.toHaveBeenCalled();
  });
  it("reports an iD that another account has", async () => {
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "link"), deps({ link: async () => "taken" }))).toBe("/account?orcid=taken");
  });
});

describe("ORCID callback: signing in", () => {
  it("signs in to the account with that iD linked and returns to the page asked for", async () => {
    const d = deps();
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/studies/abc"), d)).toBe("/studies/abc");
    expect(d.accountFor).toHaveBeenCalledWith(ID);
    expect(d.signIn).toHaveBeenCalledWith("acct-1");
    expect(d.link).not.toHaveBeenCalled();
  });
  it("never signs in to an account that has not linked the iD, and never links during sign-in", async () => {
    const hold = vi.fn();
    const d = deps({ accountFor: async () => null, hold });
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/"), d)).toBe(`/login?error=orcid_unlinked&next=${encodeURIComponent("/account/orcid/complete")}`);
    expect(d.signIn).not.toHaveBeenCalled();
    expect(d.link).not.toHaveBeenCalled();
    // The confirmed iD is held for linking after they log in or sign up, and the page first asked for is kept.
    expect(hold).toHaveBeenCalledWith(ID);
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/studies/abc"), d))
      .toBe(`/login?error=orcid_unlinked&next=${encodeURIComponent(`/account/orcid/complete?next=${encodeURIComponent("/studies/abc")}`)}`);
  });
  it("sends sign-in failures back to the log-in page and keeps the return path on this site", async () => {
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin"), deps({ exchange: async () => { throw new Error("x"); } }))).toBe("/login?error=orcid_error");
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin"), deps({ signIn: async () => false }))).toBe("/login?error=orcid_error");
    expect(await orcidCallback(q({ error: "access_denied" }), encodeState(STATE, "signin"), deps())).toBe("/login?error=orcid_cancelled");
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "https://evil.example"), deps())).toBe("/");
  });
});

describe("ORCID callback: a new account, as with Google", () => {
  it("makes an account for an iD nobody has, signs in, chooses an account type, then asks for an email", async () => {
    const d = deps({ accountFor: async () => null, create: vi.fn(async () => ({ userId: "new-1", needsEmail: true })) });
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/"), d))
      .toBe(`/onboarding?next=${encodeURIComponent("/account/orcid/email")}`);
    expect(d.signIn).toHaveBeenCalledWith("new-1");
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/studies/abc"), d))
      .toBe(`/onboarding?next=${encodeURIComponent(`/account/orcid/email?next=${encodeURIComponent("/studies/abc")}`)}`);
  });
  it("skips the email step when the ORCID record gave a verified email", async () => {
    const d = deps({ accountFor: async () => null, create: async () => ({ userId: "new-1", needsEmail: false }) });
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/"), d)).toBe(`/onboarding?next=${encodeURIComponent("/dashboard")}`);
  });
  it("sends someone whose ORCID email already has an account to log in and link, never making a second account", async () => {
    const hold = vi.fn();
    const d = deps({ accountFor: async () => null, create: async () => "email_taken" as const, hold });
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/"), d))
      .toBe(`/login?error=orcid_email_exists&next=${encodeURIComponent("/account/orcid/complete")}`);
    expect(hold).toHaveBeenCalledWith(ID);
    expect(d.signIn).not.toHaveBeenCalled();
  });
  it("asks again for the email of an existing ORCID-made account that has none", async () => {
    const d = deps({ needsEmail: async () => true });
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/studies/abc"), d)).toBe(`/account/orcid/email?next=${encodeURIComponent("/studies/abc")}`);
    expect(await orcidCallback(q({ code: "c", state: STATE }), encodeState(STATE, "signin", "/studies/abc"), deps({ needsEmail: async () => false }))).toBe("/studies/abc");
  });
});
