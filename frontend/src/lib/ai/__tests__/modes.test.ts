import { describe, expect, it } from "vitest";
import { effortFor, featureFor } from "../modes";
import { aiErrorAction } from "@/components/ai/ai-error";
import { USER_MESSAGES } from "../types";

describe("Standard and Deep", () => {
  it("charges the Deep row only for a Deep request on a feature that has one", () => {
    expect(featureFor("pdf_qa", "deep")).toBe("pdf_qa_deep");
    expect(featureFor("pdf_qa", "standard")).toBe("pdf_qa");
    expect(featureFor("pdf_qa", "anything")).toBe("pdf_qa");
    expect(featureFor("writing_rewrite", "deep")).toBe("writing_rewrite");
    expect(effortFor("medium", "deep")).toBe("high");
    expect(effortFor("low", "standard")).toBe("low");
  });
  it("offers the link that fixes a credits or plan problem", () => {
    expect(aiErrorAction(USER_MESSAGES.insufficient_credits)).toEqual({ href: "/billing#credits", label: "Buy credits" });
    expect(aiErrorAction(USER_MESSAGES.plan_required)?.label).toBe("See plans");
    expect(aiErrorAction(USER_MESSAGES.team_pool_exhausted)?.label).toBe("Open Billing");
    expect(aiErrorAction("Something else went wrong.")).toBeNull();
    expect(USER_MESSAGES.insufficient_credits).not.toMatch(/reset/);
  });
});
