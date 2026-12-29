// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A tool with requiresAccount (the Questionnaire Builder) asks a signed-out visitor to sign in before it builds. Whether someone is signed
// in is known a moment after the page loads, later on a slow connection. A press before that must wait for the answer, not skip it.

const session = vi.hoisted(() => ({ getSession: vi.fn() }));
const trackCalculator = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: session }) }));
vi.mock("@/components/analytics/tracker", () => ({ trackCalculator }));
vi.mock("@/app/tools/actions", () => ({
  listMyStudiesForTools: async () => [], applyToolAction: vi.fn(), insertMethodsIntoProtocol: vi.fn(), recordToolExport: vi.fn(), saveCalculationToStudy: vi.fn(),
}));

import { ToolRunner } from "../tool-runner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROMPT = "Sign in to build and export";
const SIGNED_IN = { data: { session: { access_token: "x" } } }, SIGNED_OUT = { data: { session: null } };

let root: Root | null = null, el: HTMLElement, answer: (value: unknown) => void, fail: (why: Error) => void;
/** The text of everything that was ever added to the page, so something shown for only a moment is seen too. */
let everShown: () => string;

beforeEach(() => {
  localStorage.clear();
  trackCalculator.mockClear();
  const reply = new Promise((resolve, reject) => { answer = resolve; fail = reject; });
  reply.catch(() => {}); // a failed check is the component's to handle
  session.getSession.mockReset().mockReturnValue(reply);
});
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; });

async function open(slug: string) {
  el = document.body.appendChild(document.createElement("div"));
  let added = "";
  const note = (records: MutationRecord[]) => { for (const r of records) for (const n of r.addedNodes) added += ` ${n.textContent}`; };
  const observer = new MutationObserver(note);
  await act(async () => { root = createRoot(el); root.render(createElement(ToolRunner, { slug })); });
  observer.observe(el, { childList: true, subtree: true });
  everShown = () => { note(observer.takeRecords()); return added; };
}
const button = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const press = () => act(async () => { button().click(); });
const results = () => el.querySelector('section[aria-label="Results"]');
const asksToSignIn = () => el.textContent!.includes(PROMPT);

describe("Build, pressed before it is known whether the visitor is signed in", () => {
  it("waits, then asks a signed-out visitor to sign in", async () => {
    await open("questionnaire-builder");
    await press();
    expect(results()).toBeNull();
    expect(asksToSignIn()).toBe(false);
    expect(button().getAttribute("aria-busy")).toBe("true");
    await act(async () => { answer(SIGNED_OUT); });
    expect(asksToSignIn()).toBe(true);
    expect(results()).toBeNull();
    expect(everShown()).not.toContain("Copy results"); // no result, not even for a moment
    expect(button().disabled).toBe(false);
    expect(trackCalculator).not.toHaveBeenCalled();
  });

  it("waits, then builds once for someone who is signed in, without showing them the sign-in prompt", async () => {
    await open("questionnaire-builder");
    await press();
    await press(); // a second, impatient press
    expect(results()).toBeNull();
    await act(async () => { answer(SIGNED_IN); });
    expect(results()).not.toBeNull();
    expect(trackCalculator).toHaveBeenCalledTimes(1);
    expect(everShown()).not.toContain(PROMPT);
    expect(button().hasAttribute("aria-busy")).toBe(false);
  });

  it("asks to sign in when the check fails", async () => {
    await open("questionnaire-builder");
    await press();
    await act(async () => { fail(new Error("offline")); });
    expect(asksToSignIn()).toBe(true);
    expect(results()).toBeNull();
  });
});

describe("Build, pressed once the answer is known", () => {
  it("asks a signed-out visitor to sign in", async () => {
    await open("questionnaire-builder");
    await act(async () => { answer(SIGNED_OUT); });
    expect(asksToSignIn()).toBe(false); // only after a press
    await press();
    expect(asksToSignIn()).toBe(true);
    expect(results()).toBeNull();
  });

  it("builds at once for someone who is signed in", async () => {
    await open("questionnaire-builder");
    await act(async () => { answer(SIGNED_IN); });
    act(() => { button().click(); });
    expect(results()).not.toBeNull();
    expect(everShown()).not.toContain(PROMPT);
  });
});

it("a tool that needs no account calculates at once and never checks the session", async () => {
  await open("odds-ratio-calculator");
  act(() => { button().click(); });
  expect(results()).not.toBeNull();
  expect(session.getSession).not.toHaveBeenCalled();
});
