import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EMBED_DIM } from "../embed";
import { hybridPassages } from "../retrieve";
import { supabaseProjectData } from "@/lib/assistant/data";

// Word + meaning retrieval as PDF Ask, Compare and the assistant's search_pdfs use it (lib/pdf/retrieve.ts), with a fake database.

type Row = { chunk_id: number; document_id: string; page: number; idx: number; text: string };
const row = (id: number, doc = "d1"): Row => ({ chunk_id: id, document_id: doc, page: id, idx: 0, text: `passage ${id}` });

function fakeDb(words: Row[], meaning: (Row & { similarity: number })[] | Error) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "search_pdf_chunks") return { data: words, error: null };
      if (fn === "search_pdf_chunks_by_meaning") return meaning instanceof Error ? { data: null, error: { message: meaning.message } } : { data: meaning, error: null };
      return { data: null, error: { message: "unknown" } };
    },
    from: () => ({ select: () => ({ in: async () => ({ data: [{ id: "d1", title: "Paper one" }, { id: "d2", title: "Paper two" }] }) }) }),
  };
  return { db: db as unknown as SupabaseClient, calls };
}

function voyageUp() {
  vi.stubEnv("VOYAGE_API_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ embedding: Array(EMBED_DIM).fill(0.1), index: 0 }] }), { status: 200 })));
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("hybridPassages", () => {
  it("uses word search alone when meaning search is not configured", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const f = fakeDb([row(1), row(2)], [{ ...row(9), similarity: 0.9 }]);
    const out = await hybridPassages(f.db, "  prevalence   of ROP ", ["d1"], 5);
    expect(out.map((r) => r.chunk_id)).toEqual([1, 2]);
    expect(f.calls.map((c) => c.fn)).toEqual(["search_pdf_chunks"]);
    expect(f.calls[0].args).toMatchObject({ p_query: "prevalence of ROP", p_document_ids: ["d1"] });
  });

  it("adds paraphrase matches from meaning search, a passage found by both first", async () => {
    voyageUp();
    const f = fakeDb([row(1), row(2)], [{ ...row(2), similarity: 0.8 }, { ...row(3), similarity: 0.7 }, { ...row(4), similarity: 0.1 }]);
    const out = await hybridPassages(f.db, "how many babies had eye disease", ["d1"], 10);
    expect(out.map((r) => r.chunk_id)).toEqual([2, 1, 3]);
    expect(f.calls.map((c) => c.fn).sort()).toEqual(["search_pdf_chunks", "search_pdf_chunks_by_meaning"]);
  });

  it("falls back to word search when meaning search fails", async () => {
    voyageUp();
    const f = fakeDb([row(1)], new Error("function missing"));
    expect((await hybridPassages(f.db, "question", ["d1"], 5)).map((r) => r.chunk_id)).toEqual([1]);
  });

  it("reads nothing without documents or a query", async () => {
    const f = fakeDb([row(1)], []);
    expect(await hybridPassages(f.db, "q", [], 5)).toEqual([]);
    expect(await hybridPassages(f.db, "   ", ["d1"], 5)).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });
});

describe("assistant search_pdfs data", () => {
  it("searches by words and meaning within the scoped PDFs, with titles", async () => {
    voyageUp();
    const f = fakeDb([row(1, "d1")], [{ ...row(5, "d2"), similarity: 0.6 }]);
    const hits = await supabaseProjectData(f.db).searchPdfs("sample size", ["d1", "d2"], 8);
    expect(hits).toEqual([
      { documentId: "d1", title: "Paper one", page: 1, text: "passage 1" },
      { documentId: "d2", title: "Paper two", page: 5, text: "passage 5" },
    ]);
    expect(f.calls.find((c) => c.fn === "search_pdf_chunks_by_meaning")?.args).toMatchObject({ p_document_ids: ["d1", "d2"] });
  });

  it("keeps word search over every readable PDF when no scope is given", async () => {
    voyageUp();
    const f = fakeDb([row(1, "d1")], [{ ...row(5, "d2"), similarity: 0.6 }]);
    const hits = await supabaseProjectData(f.db).searchPdfs("sample size", null, 8);
    expect(hits.map((h) => h.page)).toEqual([1]);
    expect(f.calls.map((c) => c.fn)).toEqual(["search_pdf_chunks"]);
    expect(f.calls[0].args).toMatchObject({ p_document_ids: null, p_limit: 8 });
  });
});
