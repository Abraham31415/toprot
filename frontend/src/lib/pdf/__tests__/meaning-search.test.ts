import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { embeddingsEnabled, embedTexts, EmbedError, EMBED_BATCH, EMBED_DIM, vectorLiteral } from "../embed";
import { mergeHits, snippet } from "../hybrid";

const vec = (x: number) => Array.from({ length: EMBED_DIM }, () => x);
function voyage(status = 200, override?: (input: string[]) => unknown) {
  return vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { input: string[] };
    const json = override ? override(body.input) : { data: body.input.map((_, i) => ({ embedding: vec(i / 1000), index: i })).reverse() };
    return new Response(JSON.stringify(json), { status });
  });
}

describe("Voyage embeddings", () => {
  beforeEach(() => { vi.stubEnv("VOYAGE_API_KEY", "test-key"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("is on only with a key", () => {
    expect(embeddingsEnabled()).toBe(true);
    vi.stubEnv("VOYAGE_API_KEY", "");
    expect(embeddingsEnabled()).toBe(false);
  });
  it("sends the model, input type and 512 dimensions, in batches, and keeps the order", async () => {
    const f = voyage();
    const texts = Array.from({ length: EMBED_BATCH + 5 }, (_, i) => `passage ${i}`);
    const out = await embedTexts(texts, "document", f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledTimes(2);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.voyageai.com/v1/embeddings");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "voyage-4-lite", input_type: "document", output_dimension: 512 });
    expect(out).toHaveLength(texts.length);
    expect(out[1][0]).toBeCloseTo(0.001); // sorted back by index
  });
  it("retries a server error, but not a bad key, and checks the answer", async () => {
    let n = 0;
    const flaky = vi.fn(async (_u: string, init: RequestInit) => (++n === 1 ? new Response("{}", { status: 503 }) : voyage()(_u, init)));
    expect(await embedTexts(["a"], "query", flaky as unknown as typeof fetch)).toHaveLength(1);
    expect(flaky).toHaveBeenCalledTimes(2);
    const bad = voyage(401);
    await expect(embedTexts(["a"], "query", bad as unknown as typeof fetch)).rejects.toBeInstanceOf(EmbedError);
    expect(bad).toHaveBeenCalledTimes(1);
    await expect(embedTexts(["a"], "query", voyage(200, () => ({ data: [{ embedding: [1, 2], index: 0 }] })) as unknown as typeof fetch)).rejects.toThrow(/unexpected/);
  });
  it("backs off and retries rate limiting (429)", async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const limited = vi.fn(async (_u: string, init: RequestInit) => (++n <= 2 ? new Response("{}", { status: 429 }) : voyage()(_u, init)));
      const p = embedTexts(["a"], "query", limited as unknown as typeof fetch);
      await vi.runAllTimersAsync();
      expect(await p).toHaveLength(1);
      expect(limited).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });
  it("reports persistent rate limiting as busy, without the raw status", async () => {
    vi.useFakeTimers();
    try {
      const limited = voyage(429);
      const p = embedTexts(["a"], "query", limited as unknown as typeof fetch).catch((e: unknown) => e);
      await vi.runAllTimersAsync();
      const err = await p;
      expect(err).toBeInstanceOf(EmbedError);
      expect((err as EmbedError).busy).toBe(true);
      expect((err as EmbedError).message).not.toMatch(/429/);
      expect(limited).toHaveBeenCalledTimes(4);
    } finally { vi.useRealTimers(); }
  });
  it("waits as long as Retry-After asks, up to 10 seconds", async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const f = vi.fn(async (_u: string, init: RequestInit) => (++n === 1 ? new Response("{}", { status: 429, headers: { "Retry-After": "3" } }) : voyage()(_u, init)));
      const p = embedTexts(["a"], "query", f as unknown as typeof fetch);
      await vi.advanceTimersByTimeAsync(2900);
      expect(f).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(await p).toHaveLength(1);
      expect(f).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it("is not busy for a bad key", async () => {
    const err = await embedTexts(["a"], "query", voyage(401) as unknown as typeof fetch).catch((e: unknown) => e);
    expect((err as EmbedError).busy).toBe(false);
  });
  it("needs a key", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await expect(embedTexts(["a"], "query", voyage() as unknown as typeof fetch)).rejects.toThrow(/not configured/);
  });
  it("writes pgvector's text form", () => {
    expect(vectorLiteral([0.5, -1, 2e-3])).toBe("[0.5,-1,0.002]");
  });
});

describe("merging word and meaning search", () => {
  it("puts passages found by both first, then the best of each, and labels them", () => {
    const words = [
      { document_id: "a", page: 2, headline: "[[mortality]] fell", rank: 0.9 },
      { document_id: "b", page: 1, headline: "[[mortality]] rates", rank: 0.5 },
    ];
    const meaning = [
      { chunk_id: 9, document_id: "c", page: 4, idx: 0, text: "Deaths in the first year of life fell sharply.", similarity: 0.71 },
      { chunk_id: 3, document_id: "b", page: 1, idx: 0, text: "Mortality rates...", similarity: 0.6 },
      { chunk_id: 5, document_id: "d", page: 1, idx: 0, text: "Unrelated text", similarity: 0.1 },
    ];
    const out = mergeHits(words, meaning);
    expect(out.map((h) => [h.documentId, h.match])).toEqual([["b", "both"], ["a", "words"], ["c", "meaning"]]);
    expect(out[2].headline).toBe("Deaths in the first year of life fell sharply.");
  });
  it("shortens a long passage at a word", () => {
    expect(snippet("word ".repeat(100), 30)).toBe("word word word word word word...");
  });
});
