import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearEmbeddingCache, rankByWordsAndMeaning, type Embed } from "../rank";

// Meaning is faked with tiny vectors: each text's vector is set by a keyword, so "same idea, other words" can be tested exactly.
const VEC: [RegExp, number[]][] = [[/myopia|short-sighted|nearsighted/i, [1, 0, 0]], [/cataract|lens opacity/i, [0, 1, 0]], [/malaria/i, [0, 0, 1]]];
const vec = (t: string) => VEC.find(([re]) => re.test(t))?.[1] ?? [0.1, 0.1, 0.1];
const fakeEmbed = (): Embed & { calls: string[][] } => {
  const calls: string[][] = [];
  const f = (async (texts: string[]) => { calls.push(texts); return texts.map(vec); }) as unknown as Embed & { calls: string[][] };
  f.calls = calls;
  return f;
};

const refs = [
  { id: "a", text: "Prevalence of myopia among schoolchildren in Kampala" },
  { id: "b", text: "Short-sighted children: refractive error in African schools" },
  { id: "c", text: "Cataract surgical coverage in rural Uganda" },
  { id: "d", text: "Malaria retinopathy in children" },
];

beforeEach(() => clearEmbeddingCache());

describe("ranking references by words and meaning", () => {
  it("uses words only without embeddings, keeping only overlapping items", async () => {
    const r = await rankByWordsAndMeaning("myopia among schoolchildren", refs, { limit: 5 });
    expect(r.map((x) => [x.item.id, x.match])).toEqual([["a", "words"]]);
  });
  it("finds a reference that says the same thing in other words", async () => {
    const r = await rankByWordsAndMeaning("myopia among schoolchildren", refs, { limit: 5, embed: fakeEmbed() });
    expect(r.map((x) => [x.item.id, x.match])).toEqual([["a", "both"], ["b", "meaning"]]);
    expect(r[1].meaning).toBeCloseTo(1);
  });
  it("drops weak meaning matches and respects the word threshold", async () => {
    const r = await rankByWordsAndMeaning("cataract coverage children", refs, { limit: 5, embed: fakeEmbed(), minWords: 0.5 });
    expect(r.map((x) => x.item.id)).toEqual(["c"]);
  });
  it("falls back to words when the embedding service fails", async () => {
    const r = await rankByWordsAndMeaning("myopia among schoolchildren", refs, { limit: 5, embed: async () => { throw new Error("down"); } });
    expect(r.map((x) => x.item.id)).toEqual(["a"]);
  });
  it("fills up to the limit in word order when asked (for drafting)", async () => {
    const r = await rankByWordsAndMeaning("myopia", refs, { limit: 3, fill: true });
    expect(r.map((x) => x.item.id)).toEqual(["a", "b", "c"]);
  });
  it("embeds each reference once while the server is warm", async () => {
    const e = fakeEmbed();
    await rankByWordsAndMeaning("myopia", refs, { limit: 2, embed: e });
    await rankByWordsAndMeaning("cataract", refs, { limit: 2, embed: e });
    const docs = e.calls.filter((c) => c.length > 1);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toHaveLength(4);
  });
  it("compares at most 300 references by meaning, the best word matches first", async () => {
    const many = Array.from({ length: 320 }, (_, i) => ({ id: String(i), text: i === 319 ? "myopia myopia" : `unrelated text ${i}` }));
    const e = fakeEmbed();
    const spy = vi.fn(e);
    const r = await rankByWordsAndMeaning("myopia", many, { limit: 3, embed: spy as unknown as Embed });
    expect(spy.mock.calls.find((c) => c[1] === "document")![0]).toHaveLength(300);
    expect(r[0].item.id).toBe("319");
  });
});
