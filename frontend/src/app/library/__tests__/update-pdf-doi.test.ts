// A DOI typed on a PDF is taken in any of its usual forms ("doi:10...", "https://doi.org/10...", bare), as everywhere else.
import { beforeEach, expect, it, vi } from "vitest";

const PDF_ID = "33333333-3333-4333-8333-333333333333";
const updates: Record<string, unknown>[] = [];

function query(op: "select" | "update", patch?: Record<string, unknown>) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "limit", "in", "order"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: { doi: null, reference_id: "linked" }, error: null });
  q.then = (r: (v: unknown) => unknown) => { if (op === "update") updates.push(patch!); return Promise.resolve({ data: [], error: null }).then(r); };
  return q;
}
const db = {
  auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
  from: () => ({ select: () => query("select"), update: (p: Record<string, unknown>) => query("update", p) }),
};
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("@/lib/pdf/store", () => ({ PDF_BUCKET: "b", adminDb: () => db, cleanupAbandonedUploads: async () => 0, insertChunks: async () => null, removeStoredFiles: async () => null }));
beforeEach(() => { updates.length = 0; });

it.each([
  ["doi:10.1016/J.OPHTHA.2020.01.001", "10.1016/j.ophtha.2020.01.001"],
  ["https://doi.org/10.1016/j.ophtha.2020.01.001", "10.1016/j.ophtha.2020.01.001"],
  [" 10.1016/j.ophtha.2020.01.001 ", "10.1016/j.ophtha.2020.01.001"],
  ["", null],
])("saves %j as %j", async (typed, saved) => {
  const { updatePdf } = await import("../actions");
  expect(await updatePdf(PDF_ID, { doi: typed })).toEqual({});
  expect(updates[0]).toMatchObject({ doi: saved });
});

it("still refuses text that is not a DOI", async () => {
  const { updatePdf } = await import("../actions");
  expect(await updatePdf(PDF_ID, { doi: "my paper" })).toEqual({ error: "That does not look like a DOI." });
  expect(updates).toEqual([]);
});
