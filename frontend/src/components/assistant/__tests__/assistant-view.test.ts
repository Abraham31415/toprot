import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The AI assistant's conversation list: "New conversation" shows as the current one when nothing else is open.
vi.mock("@/app/assistant/actions", () => ({ deleteThread: vi.fn(), getThread: vi.fn(), listThreads: vi.fn() }));
vi.mock("@/app/literature/actions", () => ({ saveWorksToStudy: vi.fn() }));
vi.mock("@/lib/assistant/progress", () => ({ streamAsk: vi.fn() }));
import { AssistantView } from "../assistant-view";

const options = { studies: [{ id: "s1", title: "Malaria study" }], manuscripts: [], pdfs: [] } as unknown as Parameters<typeof AssistantView>[0]["options"];
const threads = [{ id: "t1", title: "Earlier question", updatedAt: "2026-12-17T10:00:00Z", studyId: "s1" }] as unknown as Parameters<typeof AssistantView>[0]["initialThreads"];

describe("AI assistant: New conversation", () => {
  it("is a working button, marked as the current conversation when none is open", () => {
    const html = renderToStaticMarkup(createElement(AssistantView, { initialThreads: threads, options }));
    const btn = html.split("</button>").find((part) => part.includes("New conversation")) ?? "";
    expect(btn).toContain('type="button"');
    expect(btn).toContain('aria-pressed="true"');
    expect(btn).toContain("border-cobalt");
    expect(html).toContain('id="as-text"');
  });
});

describe("AI assistant: Ask the literature", () => {
  const html = renderToStaticMarkup(createElement(AssistantView, { initialThreads: threads, options }));
  it("has its own box, above the project form, and is not in the task list", () => {
    expect(html).toContain('id="as-question"');
    expect(html.indexOf('id="as-question"')).toBeLessThan(html.indexOf('id="as-text"'));
    expect(html).toContain("Search and answer");
    expect(html).not.toContain('<option value="ask_literature"');
    expect(html).toContain('<option value="ask_papers"');
  });
});

describe("AI assistant: who may ask the literature", () => {
  const draw = (literature?: "plan" | "free" | "used" | "low", initialQuestion?: string) => renderToStaticMarkup(createElement(AssistantView, { initialThreads: [], options, literature, initialQuestion }));
  it("says what a question costs, and where the plans are once the free one is gone", () => {
    expect(draw("plan")).toContain("Usually 40 to 120 credits.");
    expect(draw("plan")).not.toMatch(/Paid plans|free question/);
    expect(draw("free")).toContain("You have one free question.");
    expect(draw("used")).toMatch(/You have used your free question\..*href="\/pricing"/);
    expect(draw("low")).toMatch(/Your free question needs 120 credits.*href="\/pricing"/);
    expect(draw()).toContain("Paid plans.");
  });
  it("puts a question from the public page in its box, without sending it", () => {
    expect(draw("free", "Is myopia rising?")).toMatch(/<input id="as-question"[^>]*value="Is myopia rising\?"/);
  });
});

describe("AI assistant: one look with the rest of ToProt", () => {
  const html = renderToStaticMarkup(createElement(AssistantView, { initialThreads: threads, options }));
  it("offers Standard or Deep instead of a thorough checkbox and a tier name", () => {
    expect(html).toContain('aria-label="AI mode"');
    expect(html).toContain(">Standard<");
    expect(html).toContain(">Deep<");
    expect(html).not.toContain("Expected tier");
    expect(html).not.toContain("Thorough pass");
    expect(html).toContain("data-ai-button");
  });
  it("shows tap-to-ask examples and folds past conversations behind one row on a phone", () => {
    expect(html).toContain("What would an ethics committee ask about my sample size and consent?");
    expect(html).toContain("Past conversations (1)");
    expect(html).toMatch(/id="past-chats"[^>]*max-lg:hidden/);
  });
});
