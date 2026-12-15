import { beforeEach, describe, expect, it, vi } from "vitest";
import { readEvents, type StreamEvent } from "@/lib/assistant/progress";
import { POST } from "../route";

const askAssistant = vi.fn();
vi.mock("@/app/assistant/actions", () => ({ askAssistant: (...a: unknown[]) => askAssistant(...a) }));

const post = (body: unknown, headers: Record<string, string> = {}) => new Request("https://toprot.org/api/assistant", {
  method: "POST", headers: { origin: "https://toprot.org", host: "toprot.org", "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body),
});
const events = async (res: Response) => { const out: StreamEvent[] = []; for await (const e of readEvents(res.body!)) out.push(e); return out; };
const input = { task: "protocol_review", message: "What is missing?", idempotencyKey: "k".repeat(12) };

beforeEach(() => { askAssistant.mockReset(); });

describe("POST /api/assistant", () => {
  it("streams a line per new step, then the result", async () => {
    askAssistant.mockImplementation(async (_i, onStep: (s: unknown) => void) => {
      onStep({ kind: "start" }); onStep({ kind: "thinking", pass: 1 }); onStep({ kind: "tool", name: "get_protocol" }); onStep({ kind: "tool", name: "get_protocol" });
      onStep({ kind: "checking" });
      return { threadId: "t1", message: { id: "m1" } };
    });
    const res = await POST(post(input));
    expect(res.headers.get("content-type")).toMatch(/ndjson/);
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(await events(res)).toEqual([
      { type: "step", label: "Checking your project..." }, { type: "step", label: "Thinking..." }, { type: "step", label: "Reading the protocol..." },
      { type: "step", label: "Checking the answer against the sources..." }, { type: "done", result: { threadId: "t1", message: { id: "m1" } } },
    ]);
    expect(askAssistant).toHaveBeenCalledWith(input, expect.any(Function));
  });

  it("ends with a safe error when the pipeline throws", async () => {
    askAssistant.mockRejectedValue(new Error("boom"));
    expect((await events(await POST(post(input)))).at(-1)).toEqual({ type: "done", result: { error: expect.stringMatching(/not charged/) } });
  });

  it("refuses another site, a non-JSON body and bad input before doing any work", async () => {
    expect((await POST(post(input, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(post(input, { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(post("not json"))).status).toBe(400);
    expect((await POST(post([1, 2]))).status).toBe(400);
    expect(askAssistant).not.toHaveBeenCalled();
  });
});
