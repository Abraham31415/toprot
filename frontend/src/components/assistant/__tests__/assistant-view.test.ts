import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The AI assistant's conversation list: "New conversation" shows as the current one when nothing else is open.
vi.mock("@/app/assistant/actions", () => ({ deleteThread: vi.fn(), getThread: vi.fn(), listThreads: vi.fn() }));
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
