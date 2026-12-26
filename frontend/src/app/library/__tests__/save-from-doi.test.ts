import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const STUDY = "11111111-1111-4111-8111-111111111111";
const REF = "22222222-2222-4222-8222-222222222222";
const PDF = new TextEncoder().encode("%PDF-1.7 test");

const state: {
  user: { id: string } | null; copies: { url: string; pdfUrl?: string; host: string }[]; fetched: string[]; failUrls: Set<string>;
  uploads: string[]; stored: Map<string, Uint8Array>; docs: Row[]; updates: Row[]; refs: Row[]; access: Row | null; upserts: Row[]; deletes: number; libraryDocs?: number; fetchTimeouts: number[]; slowMs?: number;
} = { user: null, copies: [], fetched: [], failUrls: new Set(), uploads: [], stored: new Map(), docs: [], updates: [], refs: [], access: null, upserts: [], deletes: 0, fetchTimeouts: [] };

/** A chainable query whose result is decided when it is awaited, from the table and the filters given. */
function query(table: string, op: "select" | "update" | "delete", patch?: Row) {
  const where: Row = {};
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "in", "ilike", "neq"]) q[m] = () => q;
  q.eq = (k: string, v: unknown) => { where[k] = v; return q; };
  const rows = () => {
    if (table === "study_references") return state.refs.filter((r) => (!where.id || r.id === where.id) && (!where.study_id || r.study_id === where.study_id));
    if (table === "pdf_documents") return state.docs.filter((d) => (!where.id || d.id === where.id) && (!where.owner_id || d.owner_id === where.owner_id) && (!where.sha256 || d.sha256 === where.sha256));
    if (table === "user_library_access") return state.access ? [state.access] : [];
    if (table === "studies") return [{ id: STUDY, title: "My study" }];
    return [];
  };
  const run = () => {
    if (op === "update") { const hit = rows(); for (const d of hit) Object.assign(d, patch); state.updates.push({ table, ...patch }); return { data: hit.map((d) => ({ id: d.id })), error: null }; }
    if (op === "delete") { state.deletes++; state.access = null; return { data: null, error: null }; }
    return { data: rows(), error: null };
  };
  q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
  q.single = async () => ({ data: rows()[0] ?? null, error: null });
  q.then = (r: (v: unknown) => unknown) => Promise.resolve(run()).then(r);
  return q;
}

const userDb = {
  auth: { getUser: async () => ({ data: { user: state.user } }) },
  from: (table: string) => ({
    select: () => query(table, "select"),
    update: (patch: Row) => query(table, "update", patch),
    delete: () => query(table, "delete"),
    upsert: async (row: Row) => { state.upserts.push(row); return { error: null }; },
  }),
  storage: { from: () => ({
    upload: async (path: string, bytes: Uint8Array) => { state.uploads.push(path); state.stored.set(path, bytes); return { error: null }; },
    download: async (path: string) => { const b = state.stored.get(path); return b ? { data: new Blob([b as BlobPart]), error: null } : { data: null, error: { message: "missing" } }; },
  }) },
};

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => userDb }));
vi.mock("@/lib/pdf/store", () => ({
  PDF_BUCKET: "research-pdfs",
  adminDb: () => ({
    rpc: async () => ({ data: { plan: "free", max_documents: 100, max_storage_bytes: 1e9, max_file_bytes: 20e6, documents: state.libraryDocs ?? 0, bytes: 0 }, error: null }),
    from: () => ({ insert: async (row: Row) => { state.docs.push({ ...row, reference_id: null, study_id: null }); return { error: null }; } }),
  }),
  cleanupAbandonedUploads: async () => 0,
  insertChunks: async () => null,
  removeStoredFiles: async () => 0,
}));
vi.mock("@/lib/pdf/extract", () => ({
  extractPdf: async () => ({ pages: ["A study of things"], pageCount: 1, info: {}, truncated: false, status: "ready", doi: undefined }),
  guessTitle: () => "A study of things",
  PdfError: class extends Error {},
}));
vi.mock("@/lib/pdf/ocr", () => ({ ocrEnabled: () => false, pagesNeedingOcr: () => [] }));
vi.mock("@/lib/pdf/embed", () => ({ embeddingsEnabled: () => false }));
vi.mock("@/lib/pdf/embed-store", () => ({ embedPending: async () => {} }));
vi.mock("@/app/literature/actions", () => ({ saveWorksToStudy: async () => ({ saved: 0, skipped: [], failed: [] }) }));
vi.mock("@/lib/literature/fulltext", async (orig) => ({
  ...(await orig<typeof import("@/lib/literature/fulltext")>()),
  findFreeCopies: async () => state.copies,
}));
vi.mock("@/lib/literature/fetch-pdf", async (orig) => {
  const real = await orig<typeof import("@/lib/literature/fetch-pdf")>();
  return {
    ...real,
    fetchPdf: async (url: string, opts: { timeoutMs?: number }) => { state.fetched.push(url); state.fetchTimeouts.push(opts.timeoutMs ?? -1); if (state.slowMs) vi.setSystemTime(Date.now() + state.slowMs); if (state.failUrls.has(url)) throw new real.PdfFetchError("The site holding the PDF returned an error (403).", "http"); return PDF; },
  };
});

import { getLibraryAccess, saveLibraryAccess, savePdfFromDoi } from "../actions";

beforeEach(() => {
  state.user = { id: "u1" };
  state.copies = [{ url: "https://repo.example.org/1", pdfUrl: "https://repo.example.org/1.pdf", host: "repository" }];
  state.fetched = []; state.failUrls = new Set(); state.uploads = []; state.stored = new Map(); state.docs = []; state.updates = []; state.upserts = []; state.deletes = 0; state.access = null; state.libraryDocs = 0; state.fetchTimeouts = []; state.slowMs = 0;
  state.refs = [{ id: REF, study_id: STUDY, title: "A study of things", doi: "10.1000/xyz" }];
});

describe("savePdfFromDoi", () => {
  it("downloads the free PDF the lookup returned, stores it in the user's folder, records the DOI and links the reference", async () => {
    const r = await savePdfFromDoi("https://doi.org/10.1000/XYZ", { studyId: STUDY, referenceId: REF });
    expect(r).toMatchObject({ ok: true, note: "Linked to the reference." });
    expect(state.fetched).toEqual(["https://repo.example.org/1.pdf"]);
    expect(state.uploads).toHaveLength(1);
    expect(state.uploads[0]).toMatch(/^u1\/[0-9a-f-]{36}\.pdf$/);
    const doc = state.docs[0];
    expect(doc).toMatchObject({ owner_id: "u1", doi: "10.1000/xyz", reference_id: REF, study_id: STUDY });
  });
  it("tries the next free PDF when one cannot be downloaded", async () => {
    state.copies = [
      { url: "https://a.example.org/1", pdfUrl: "https://a.example.org/1.pdf", host: "publisher" },
      { url: "https://b.example.org/1", pdfUrl: "https://b.example.org/1.pdf", host: "repository" },
    ];
    state.failUrls.add("https://a.example.org/1.pdf");
    expect(await savePdfFromDoi("10.1000/xyz")).toMatchObject({ ok: true });
    expect(state.fetched).toEqual(["https://a.example.org/1.pdf", "https://b.example.org/1.pdf"]);
  });
  it("gives each download a time limit and stops trying once the time for the paper is used up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      state.copies = ["a", "b", "c"].map((h) => ({ url: `https://${h}.example.org/1`, pdfUrl: `https://${h}.example.org/1.pdf`, host: "repository" }));
      for (const h of ["a", "b", "c"]) state.failUrls.add(`https://${h}.example.org/1.pdf`);
      state.slowMs = 16_000;
      const r = await savePdfFromDoi("10.1000/xyz");
      expect(r).toMatchObject({ ok: false });
      // Two tries use 32 of the 35 seconds, so the third site is not tried.
      expect(state.fetched).toEqual(["https://a.example.org/1.pdf", "https://b.example.org/1.pdf"]);
      expect(state.fetchTimeouts[0]).toBe(20_000);
      expect(state.fetchTimeouts[1]).toBeLessThanOrEqual(19_000);
    } finally { vi.useRealTimers(); }
  });
  it("says so when there is no free PDF, or only a web page, and fetches nothing", async () => {
    state.copies = [];
    expect(await savePdfFromDoi("10.1000/xyz")).toEqual({ ok: false, noCopy: true, error: "No free copy of this paper was found." });
    state.copies = [{ url: "https://publisher.example.com/a", host: "publisher" }];
    expect(await savePdfFromDoi("10.1000/xyz")).toMatchObject({ ok: false, error: expect.stringContaining("web page, not a PDF") });
    expect(state.fetched).toEqual([]);
    expect(state.uploads).toEqual([]);
  });
  it("marks a full library, so a run of saves can stop, and fetches nothing", async () => {
    state.libraryDocs = 100;
    expect(await savePdfFromDoi("10.1000/xyz")).toMatchObject({ ok: false, limit: true, error: expect.stringContaining("maximum of 100 PDFs") });
    expect(state.fetched).toEqual([]);
  });
  it("reports a failed download with the way round it", async () => {
    state.failUrls.add("https://repo.example.org/1.pdf");
    expect(await savePdfFromDoi("10.1000/xyz")).toEqual({ ok: false, error: "The site holding the PDF returned an error (403). You can open the free version and upload the file yourself." });
    expect(state.uploads).toEqual([]);
  });
  it("refuses without signing in, with a bad DOI, or for a reference with another DOI", async () => {
    expect(await savePdfFromDoi("nonsense")).toMatchObject({ ok: false, error: "That is not a valid DOI." });
    expect(await savePdfFromDoi("10.1000/other", { studyId: STUDY, referenceId: REF })).toMatchObject({ ok: false, error: expect.stringContaining("another DOI") });
    state.user = null;
    expect(await savePdfFromDoi("10.1000/xyz")).toMatchObject({ ok: false, error: "Sign in to use your PDF library." });
    expect(state.fetched).toEqual([]);
  });
});

describe("library access", () => {
  it("saves a valid https prefix for the user, refuses anything else, and clears it", async () => {
    expect(await saveLibraryAccess(" https://proxy.example.edu/login?url= ")).toEqual({});
    expect(state.upserts[0]).toMatchObject({ user_id: "u1", proxy_prefix: "https://proxy.example.edu/login?url=" });
    expect((await saveLibraryAccess("http://proxy.example.edu/login?url=")).error).toMatch(/https address/);
    expect(state.upserts).toHaveLength(1);
    state.access = { proxy_prefix: "https://proxy.example.edu/login?url=" };
    expect(await getLibraryAccess()).toBe("https://proxy.example.edu/login?url=");
    expect(await saveLibraryAccess("")).toEqual({});
    expect(state.deletes).toBe(1);
    state.user = null;
    expect(await getLibraryAccess()).toBeNull();
  });
});
