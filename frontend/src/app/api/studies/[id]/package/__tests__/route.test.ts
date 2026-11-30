import { beforeEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";

const requireProject = vi.fn();
vi.mock("@/lib/datastudio/server", () => ({
  projectLimits: async () => ({ exports: ["csv", "python"] }),
  usage: async () => undefined,
  audit: async () => undefined,
  loadVersionData: async () => ({ variables: [], columns: [] }),
}));
vi.mock("@/lib/collab/access", () => ({ requireProject: (...a: unknown[]) => requireProject(...a) }));

const ID = "11111111-1111-4111-8111-111111111111";
const VID = "22222222-2222-4222-8222-222222222222";

type Rows = Record<string, unknown>;
function fakeSupabase(t: { study?: Rows | null; refs?: Rows[]; linked?: Rows[]; versions?: Rows[]; outputs?: Rows[]; manuscripts?: Rows[]; files?: Record<string, Uint8Array> }) {
  const chain = (data: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "in", "order", "limit"]) c[m] = () => c;
    c.single = async () => ({ data, error: null });
    (c as { then: unknown }).then = (res: (v: unknown) => unknown) => res({ data, error: null });
    return c;
  };
  return {
    from: (table: string) => chain(
      table === "studies" ? t.study : table === "study_references" ? t.refs ?? [] : table === "protocol_versions" ? t.versions ?? [] : table === "generated_outputs" ? t.outputs ?? [] : table === "manuscripts" ? t.manuscripts ?? [] : [],
    ),
    rpc: () => Promise.resolve({ data: t.linked ?? [], error: null }),
    storage: { from: () => ({ download: async (p: string) => (t.files?.[p] ? { data: new Blob([t.files[p] as BlobPart]), error: null } : { data: null, error: { message: "missing" } }) }) },
  };
}

const call = async (id = ID, query = "") => {
  const { GET } = await import("../route");
  return GET(new Request(`http://x/api${query}`) as never, { params: Promise.resolve({ id }) });
};

beforeEach(() => { requireProject.mockReset(); vi.resetModules(); });

describe("GET /api/studies/[id]/package", () => {
  it("rejects a bad id without touching the database", async () => {
    expect((await call("nope")).status).toBe(404);
    expect(requireProject).not.toHaveBeenCalled();
  });
  it("passes through the access refusal", async () => {
    requireProject.mockResolvedValue({ ok: false, error: "Sign in to continue.", status: 401 });
    const r = await call();
    expect(r.status).toBe(401);
    expect((await r.json()).error).toMatch(/sign in/i);
  });
  it("says so when there is nothing to include", async () => {
    requireProject.mockResolvedValue({ ok: true, supabase: fakeSupabase({ study: { id: ID, title: "T" } }) });
    expect((await call()).status).toBe(409);
  });
  it("zips references and the latest document of each type", async () => {
    const supabase = fakeSupabase({
      study: { id: ID, title: "Cataract study" },
      refs: [{ title: "A paper", authors: ["Smith J"], year: 2020, journal: "J", doi: "10.1/x" }],
      versions: [{ id: VID, version_number: 2 }],
      outputs: [
        { protocol_version_id: VID, output_type: "data_dictionary", file_path: "new.docx", file_format: "docx", generated_at: "2026-02-01" },
        { protocol_version_id: VID, output_type: "data_dictionary", file_path: "old.docx", file_format: "docx", generated_at: "2026-01-01" },
      ],
      files: { "new.docx": new Uint8Array([9, 9]), "old.docx": new Uint8Array([1]) },
    });
    requireProject.mockResolvedValue({ ok: true, supabase });
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/zip");
    expect(r.headers.get("content-disposition")).toContain("Cataract_study_package.zip");
    const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(["README.txt", "protocol/data_dictionary.docx", "references/references.bib", "references/references.ris"]);
    expect(Array.from(files["protocol/data_dictionary.docx"])).toEqual([9, 9]);
    expect(strFromU8(files["references/references.ris"])).toContain("A paper");
  });
  it("adds Data Studio files, and datasets only with data=1", async () => {
    const result = { method: "describe", title: "Age", methodsText: "", n: { used: 1, excluded: 0, total: 1 }, tables: [{ title: "T", columns: ["a"], rows: [[1]] }], assumptions: [], warnings: [], charts: [] };
    const mk = () => {
      const base = fakeSupabase({ study: { id: ID, title: "T" } });
      const from = (table: string) => {
        if (table === "ds_datasets") return rowsChain([{ id: "d1", name: "Data", current_version_id: "v1" }]);
        if (table === "ds_analyses") return rowsChain([{ id: "a1", dataset_id: "d1", version_id: "v1", method: "describe", title: "Age", config: { variables: ["age"] }, result }]);
        if (table === "ds_versions") return rowsChain([{ id: "v1", dataset_id: "d1", version_no: 1, checksum: "c".repeat(64), operations: [], storage_path: "p" }]);
        return base.from(table);
      };
      return { ...base, from };
    };
    const rowsChain = (data: unknown) => { const c: Record<string, unknown> = {}; for (const m of ["select", "eq", "is", "in", "order", "limit"]) c[m] = () => c; (c as { then: unknown }).then = (res: (v: unknown) => unknown) => res({ data, error: null }); return c; };
    requireProject.mockResolvedValue({ ok: true, userId: "u", supabase: mk() });
    const r0 = await call(ID, ""); if (r0.status !== 200) throw new Error(r0.status + " " + (await r0.text()));
    const plain = unzipSync(new Uint8Array(await r0.arrayBuffer()));
    expect(Object.keys(plain).filter((k) => k.startsWith("data/"))).toEqual([]);
    expect(Object.keys(plain)).toContain("analyses/01_Age.csv");
    const withData = unzipSync(new Uint8Array(await (await call(ID, "?data=1")).arrayBuffer()));
    expect(Object.keys(withData)).toContain("data/Data_v1.csv");
  });
  it("leaves out a document it cannot read and says so", async () => {
    const supabase = fakeSupabase({
      study: { id: ID, title: "T" }, refs: [{ title: "P", authors: [], year: 2020 }], versions: [{ id: VID, version_number: 1 }],
      outputs: [{ protocol_version_id: VID, output_type: "consent_form", file_path: "gone.docx", file_format: "docx", generated_at: "2026-01-01" }],
    });
    requireProject.mockResolvedValue({ ok: true, supabase });
    const files = unzipSync(new Uint8Array(await (await call()).arrayBuffer()));
    expect(files["protocol/consent_form.docx"]).toBeUndefined();
    expect(strFromU8(files["README.txt"])).toMatch(/Consent form could not be read/);
  });
  it("adds each manuscript as a Word file with its saved citation style", async () => {
    const RID = "33333333-3333-4333-8333-333333333333";
    const content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "As shown " }, { type: "citation", attrs: { items: [{ id: RID }] } }] }] };
    const supabase = fakeSupabase({
      study: { id: ID, title: "T" },
      refs: [{ id: RID, title: "Trachoma survey", authors: ["Achieng M"], year: 2019, journal: "J" }],
      manuscripts: [{ id: "m1", title: "Draft one", style_id: "ieee", content }],
    });
    requireProject.mockResolvedValue({ ok: true, supabase });
    const files = unzipSync(new Uint8Array(await (await call()).arrayBuffer()));
    const xml = strFromU8(unzipSync(files["manuscripts/Draft_one.docx"])["word/document.xml"]);
    expect(xml).toContain("[1]");
    expect(xml).toContain("Trachoma survey");
    expect(strFromU8(files["README.txt"])).toContain("manuscripts/Draft_one.docx");
  });
  it("streams a package over 5 MB in small chunks, intact", async () => {
    const big = new Uint8Array(6 * 1024 * 1024);
    for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536)); // random bytes do not compress
    const supabase = fakeSupabase({
      study: { id: ID, title: "Big" }, versions: [{ id: VID, version_number: 1 }],
      outputs: [{ protocol_version_id: VID, output_type: "data_dictionary", file_path: "big.docx", file_format: "docx", generated_at: "2026-01-01" }],
      files: { "big.docx": big },
    });
    requireProject.mockResolvedValue({ ok: true, supabase });
    const r = await call();
    expect(r.status).toBe(200);
    const reader = r.body!.getReader();
    const parts: Uint8Array[] = [];
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); }
    expect(Math.max(...parts.map((p) => p.byteLength))).toBeLessThanOrEqual(64 * 1024);
    const total = parts.reduce((n, p) => n + p.byteLength, 0);
    expect(total).toBeGreaterThan(5 * 1024 * 1024);
    const all = new Uint8Array(total); let o = 0; for (const p of parts) { all.set(p, o); o += p.byteLength; }
    const files = unzipSync(all);
    expect(files["protocol/data_dictionary.docx"].byteLength).toBe(big.byteLength);
  });
});
