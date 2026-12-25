// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiError } from "../ai/ai-error";
import { approveAndResend, clearCostApproval, noteAiButtonPress, recentAiButton } from "../ai/cost-approval";
import { confirmCostMessage } from "@/lib/ai/cost-confirm";
import { USER_MESSAGES } from "@/lib/ai/types";

const cookie = () => document.cookie.split("; ").find((c) => c.startsWith("toprot_ai_cost_ok="))?.split("=")[1];

beforeEach(() => { clearCostApproval(); document.body.innerHTML = ""; });

describe("large AI request confirm", () => {
  it("shows the credits with Run and Cancel instead of an error", () => {
    const out = renderToStaticMarkup(createElement(AiError, { message: confirmCostMessage(1_250) }));
    expect(out).toContain("about 1,250 credits. Run it?");
    expect(out).toContain(">Run<");
    expect(out).toContain(">Cancel<");
    expect(out).not.toContain('role="alert"');
  });
  it("still shows other messages as errors", () => {
    const out = renderToStaticMarkup(createElement(AiError, { message: USER_MESSAGES.insufficient_credits }));
    expect(out).toContain('role="alert"');
    expect(out).toContain("Buy credits");
  });
  it("Run records the agreement and presses the same AI button again, which keeps it for that one request", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    const onClick = vi.fn(() => noteAiButtonPress(button));
    button.addEventListener("click", onClick);
    button.click(); // the person's first press
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(recentAiButton()).toBe(button);

    expect(approveAndResend(320, recentAiButton())).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(2); // resent
    expect(cookie()).toBe("320"); // still there for the resent request

    button.click(); // any later press is a new request: the agreement no longer applies
    expect(cookie()).toBeUndefined();
  });
  it("asks the person to press again when the button is gone or the press was long ago", () => {
    const button = document.createElement("button");
    noteAiButtonPress(button);
    expect(recentAiButton(Date.now() + 60_000)).toBeNull();
    expect(approveAndResend(50, button)).toBe(false); // not in the page
    expect(cookie()).toBe("50");
    noteAiButtonPress(button); // their own press carries the agreement
    expect(cookie()).toBe("50");
  });
});
