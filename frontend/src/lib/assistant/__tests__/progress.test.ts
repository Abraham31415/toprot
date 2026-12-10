import { describe, expect, it, vi } from "vitest";
import { encodeEvent, readEvents, stepLabel, streamAsk, TOOL_LABELS, type StreamEvent } from "../progress";
import { isSameOrigin } from "@/lib/http/same-origin";

const streamOf = (chunks: string[]) => new ReadableStream<Uint8Array>({ start(c) { const e = new TextEncoder(); for (const x of chunks) c.enqueue(e.encode(x)); c.close(); } });
const collect = async (s: ReadableStream<Uint8Array>) => { const out: StreamEvent[] = []; for await (const e of readEvents(s)) out.push(e); return out; };
const DONE: StreamEvent = { type: "done", result: { error: "nope" } };

describe("step labels", () => {
  it("names each tool in plain words and never shows a raw tool name", () => {
    expect(stepLabel({ kind: "tool", name: "get_protocol" })).toBe("Reading the protocol...");
    expect(stepLabel({ kind: "tool", name: "search_pdfs" })).toBe("Searching your PDFs...");
    expect(stepLabel({ kind: "tool", name: "final_answer" })).toBe("Writing the answer...");
    expect(stepLabel({ kind: "tool", name: "something_new" })).toBe("Reading your project...");
    for (const l of Object.values(TOOL_LABELS)) expect(l).toMatch(/\.\.\.$/);
    expect(stepLabel({ kind: "thinking", pass: 1 })).not.toBe(stepLabel({ kind: "thinking", pass: 2 }));
  });
});

describe("stream lines", () => {
  it("reads one event per line, also when a line is split across chunks", async () => {
    const all = encodeEvent({ type: "step", label: "Reading the protocol..." }) + encodeEvent(DONE);
    const out = await collect(streamOf([all.slice(0, 7), all.slice(7, 40), all.slice(40)]));
    expect(out).toEqual([{ type: "step", label: "Reading the protocol..." }, DONE]);
  });

  it("skips blank, broken and unknown lines, and reads a last line without a newline", async () => {
    const out = await collect(streamOf(["\n", "{not json\n", '{"type":"other"}\n', JSON.stringify(DONE)]));
    expect(out).toEqual([DONE]);
  });
});

describe("streamAsk", () => {
  const input = { task: "protocol_review", message: "What is missing?", idempotencyKey: "k".repeat(12) };
  const answer = { threadId: "t1", message: { id: "m1" } };

  it("posts JSON to the route, reports each step, and resolves with the final result", async () => {
    const fetchImpl = vi.fn(async () => new Response(streamOf([encodeEvent({ type: "step", label: "Checking your project..." }), encodeEvent({ type: "step", label: "Searching your PDFs..." }), encodeEvent({ type: "done", result: answer as never })])));
    const labels: string[] = [];
    const r = await streamAsk(input, (l) => labels.push(l), fetchImpl as unknown as typeof fetch);
    expect(r).toEqual(answer);
    expect(labels).toEqual(["Checking your project...", "Searching your PDFs..."]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/assistant");
    expect(init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
    expect(JSON.parse(init.body as string)).toEqual(input);
  });

  it("returns the route's error, and a clear message when the stream ends without a result or the network fails", async () => {
    const refused = vi.fn(async () => Response.json({ error: "Invalid request." }, { status: 403 }));
    expect(await streamAsk(input, () => {}, refused as unknown as typeof fetch)).toEqual({ error: "Invalid request." });
    const cut = vi.fn(async () => new Response(streamOf([encodeEvent({ type: "step", label: "Thinking..." })])));
    expect(await streamAsk(input, () => {}, cut as unknown as typeof fetch)).toMatchObject({ error: expect.stringMatching(/interrupted/) });
    const down = vi.fn(async () => { throw new TypeError("network"); });
    expect(await streamAsk(input, () => {}, down as unknown as typeof fetch)).toMatchObject({ error: expect.stringMatching(/interrupted/) });
  });
});

describe("isSameOrigin", () => {
  const req = (headers: Record<string, string>) => new Request("https://toprot.org/api/assistant", { method: "POST", headers });
  it("accepts the site's own origin, including behind a proxy", () => {
    expect(isSameOrigin(req({ origin: "https://toprot.org", host: "toprot.org" }))).toBe(true);
    expect(isSameOrigin(req({ origin: "https://www.toprot.org", host: "internal:3000", "x-forwarded-host": "www.toprot.org" }))).toBe(true);
  });
  it("refuses another site, a missing origin and a malformed one", () => {
    expect(isSameOrigin(req({ origin: "https://evil.example", host: "toprot.org" }))).toBe(false);
    expect(isSameOrigin(req({ host: "toprot.org" }))).toBe(false);
    expect(isSameOrigin(req({ origin: "null", host: "toprot.org" }))).toBe(false);
  });
});
