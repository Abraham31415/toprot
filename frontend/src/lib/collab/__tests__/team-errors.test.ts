import { describe, expect, it } from "vitest";
import { teamError } from "@/lib/collab/teams";
import { collabErrorMessage } from "@/lib/collab/errors";

// Regression: team_invite raises rate_limited_owner / rate_limited_recipient. teamError matched the shorter key "rate_limited" first
// (it is a substring), so a team owner who hit the daily invitation limit was told "Too many uploads. Try again later."
describe("team error messages", () => {
  it("explains the invitation limits, not an upload limit", () => {
    expect(teamError('ERROR: rate_limited_owner')).toBe("You've sent a lot of invitations. Try again later.");
    expect(teamError('ERROR: rate_limited_recipient')).toBe("This person has been invited too often. Try again later.");
  });
  it("keeps the upload message for a plain rate_limited", () => {
    expect(teamError("rate_limited")).toBe("Too many uploads. Try again later.");
  });
  it("collab messages also pick the most specific code", () => {
    expect(collabErrorMessage("rate_limited_owner")).toMatch(/invitations/);
    expect(collabErrorMessage("rate_limited_recipient")).toMatch(/invitations/);
  });
});
