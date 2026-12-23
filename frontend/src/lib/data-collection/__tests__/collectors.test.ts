import { describe, expect, it } from "vitest";
import { collectorError, collectorInviteText, collectorLink, parseTarget, progressText, resolution } from "../collectors";

describe("collector helpers", () => {
  it("shows progress against a target", () => {
    expect(progressText(12, 30)).toBe("12 of 30");
    expect(progressText(1200, null)).toBe("1,200 entered");
  });
  it("reads targets: empty is none, only whole numbers 1 to 100,000", () => {
    expect(parseTarget("")).toEqual({ ok: true, value: null });
    expect(parseTarget(" 40 ")).toEqual({ ok: true, value: 40 });
    for (const bad of ["0", "-1", "1.5", "100001", "abc"]) expect(parseTarget(bad)).toEqual({ ok: false });
  });
  it("needs a choice for every difference", () => {
    const d = { age: { first: "40", second: "41" }, sex: { first: "1", second: null } };
    expect(resolution(d, { age: "41" })).toEqual({ missing: "sex" });
    expect(resolution(d, { age: "41", sex: "" })).toEqual({ values: { age: "41", sex: "" } });
  });
  it("words errors and the invitation", () => {
    expect(collectorError("needs_team_tools", "x")).toMatch(/Advanced and Team/);
    expect(collectorError("weird", "Fallback")).toBe("Fallback");
    expect(collectorLink("https://toprot.org/", "a".repeat(64))).toBe(`https://toprot.org/collect/join/${"a".repeat(64)}`);
    const mail = collectorInviteText({ inviterName: "Dr A", projectTitle: "Eye study", link: "https://x/collect/join/1" });
    expect(mail.subject).toBe("Dr A asked you to collect data on ToProt");
    expect(mail.text).toContain("https://x/collect/join/1");
  });
});
