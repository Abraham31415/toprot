import { beforeEach, describe, expect, it, vi } from "vitest";

// The OCR route with the database, storage and Tesseract replaced by fakes: who may run it, the claim, progress and the final status.
type Chunk = { document_id: string; page: number; idx: number; text: string; ocr?: boolean };
const USER = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
let doc: Record<string, unknown>;
let chunks: Chunk[];
let claimed: boolean;
let user: { id: string } | null;
let pageText: Record<number, string>;
let readCalls: number[];

function query(table: string) {
  const filters: [string, unknown][] = [];
  let op: "select" | "delete" | "update" = "select";
  let head = false;
  let patch: Record<string, unknown> = {};
  const rows = () => (table === "pdf_chunks" ? chunks : [doc]).filter((r) => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v || (k === "ocr" && v === false && !(r as Chunk).ocr)));
  const result = () => {
    if (op === "delete") { const gone = rows(); chunks = chunks.filter((c) => !gone.includes(c)); return { data: null, error: null }; }
    if (op === "update") { Object.assign(doc, patch); return { data: null, error: null }; }
    return head ? { count: rows().length, data: null, error: null } : { data: rows(), error: null };
  };
  const q = {
    select: (_c: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
    eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
    delete: () => { op = "delete"; return q; },
    update: (p: Record<string, unknown>) => { op = "update"; patch = p; return q; },
    insert: async (r: Chunk[]) => { chunks.push(...r); return { error: null }; },
    maybeSingle: async (): Promise<{ data: unknown; error: null }> => ({ data: rows()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res),
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    // Row-level security: the user only sees their own document.
    from: (t: string) => { const q = query(t); const orig = q.maybeSingle; q.maybeSingle = async () => (user?.id === doc.owner_id ? orig() : { data: null, error: null }); return q; },
  }),
}));
vi.mock("@/lib/pdf/store", async (orig) => ({
  ...(await orig<typeof import("@/lib/pdf/store")>()),
  adminDb: () => ({
    from: query,
    rpc: async (fn: string) => {
      if (fn !== "pdf_ocr_claim") throw new Error(fn);
      if (claimed || !(doc.ocr_pending as number[]).length) return { data: null, error: null };
      claimed = true;
      return { data: doc.ocr_pending, error: null };
    },
    storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array([37, 80, 68, 70])]), error: null }) }) },
  }),
}));
vi.mock("@/lib/pdf/ocr", async (orig) => ({
  ...(await orig<typeof import("@/lib/pdf/ocr")>()),
  openRecognizer: async () => ({
    read: async (p: number) => { readCalls.push(p); if (p === 3) throw new Error("bad page"); return { text: pageText[p] ?? "", confidence: 90 }; },
    close: async () => {},
  }),
}));

const { POST } = await import("../ocr/route");
const call = (id: unknown = DOC) => POST(new Request("http://x/api/library/ocr", { method: "POST", body: JSON.stringify({ id }) }));

beforeEach(() => {
  user = { id: USER };
  claimed = false;
  readCalls = [];
  doc = { id: DOC, owner_id: USER, storage_path: `${USER}/${DOC}.pdf`, page_count: 3, char_count: 10, status: "no_text", ocr_pending: [1, 2, 3], text_source: "pdf", ocr_claimed_until: null };
  chunks = [{ document_id: DOC, page: 1, idx: 0, text: "Downloaded" }];
  pageText = { 1: "Prevalence of glaucoma was 4.6 percent among 384 participants.", 2: "Intraocular pressure above 21 mmHg was found in 31 eyes." };
});

describe("POST /api/library/ocr", () => {
  it("needs a signed-in owner and a valid id", async () => {
    expect((await call("nope")).status).toBe(400);
    user = null;
    expect((await call()).status).toBe(401);
    user = { id: "33333333-3333-4333-8333-333333333333" };
    expect((await call()).status).toBe(404);
    expect(readCalls).toEqual([]);
  });

  it("reads the pending pages, replaces their thin text layer, marks the passages and makes the PDF searchable", async () => {
    const res = await call();
    expect(await res.json()).toEqual({ remaining: 0, done: 3, status: "ready" });
    expect(readCalls).toEqual([1, 2, 3]);
    expect(chunks.map((c) => [c.page, c.ocr])).toEqual([[1, true], [2, true]]);
    expect(chunks.some((c) => c.text === "Downloaded")).toBe(false);
    expect(doc).toMatchObject({ ocr_pending: [], ocr_claimed_until: null, status: "ready", text_source: "ocr" });
    expect(doc.char_count).toBe(10 - "Downloaded".length + pageText[1].length + pageText[2].length);
  });

  it("reports busy when another request holds the claim, and does nothing", async () => {
    claimed = true;
    expect(await (await call()).json()).toEqual({ remaining: 3, done: 0, status: "no_text", busy: true });
    expect(readCalls).toEqual([]);
  });

  it("says done straight away when nothing is pending", async () => {
    doc.ocr_pending = [];
    expect(await (await call()).json()).toEqual({ remaining: 0, done: 0, status: "no_text" });
  });

  it("keeps text_source mixed when the PDF also has a real text layer", async () => {
    chunks.push({ document_id: DOC, page: 4, idx: 0, text: "A real text layer on another page." });
    doc.ocr_pending = [2];
    await call();
    expect(doc.text_source).toBe("mixed");
  });
});
