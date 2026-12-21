import { describe, expect, it } from "vitest";
import { evidenceFiling, filingsForStudy, type Filing } from "../filing";

const f = (studyId: string, referenceId: string | null): Filing => ({ documentId: "d", studyId, referenceId, shared: false });

describe("evidenceFiling", () => {
  it("uses the named project, else the first filing with a reference", () => {
    const list = [f("a", null), f("b", "rb"), f("c", "rc")];
    expect(evidenceFiling(list)?.studyId).toBe("b");
    expect(evidenceFiling(list, "c")?.studyId).toBe("c");
    expect(evidenceFiling(list, "a")).toBeNull();
    expect(evidenceFiling([f("a", null)])).toBeNull();
  });
});

/** A client whose filing table is missing (before the migration) and whose PDFs carry the old single link. */
function oldClient() {
  const calls: string[] = [];
  const q = (table: string) => {
    const result = table === "pdf_document_projects"
      ? { data: null, error: { code: "42P01", message: 'relation "pdf_document_projects" does not exist' } }
      : { data: [{ id: "d1", study_id: "s1", reference_id: "r1", shared_with_project: true }], error: null };
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "in", "order", "limit"]) b[m] = () => b;
    b.then = (r: (v: unknown) => unknown) => Promise.resolve(result).then(r);
    return b;
  };
  return { calls, from: (t: string) => { calls.push(t); return q(t); } };
}

describe("filingsForStudy", () => {
  it("falls back to the old single link before the migration", async () => {
    const db = oldClient();
    const out = await filingsForStudy(db as never, "s1");
    expect(out).toEqual([{ documentId: "d1", studyId: "s1", referenceId: "r1", shared: true }]);
    expect(db.calls).toEqual(["pdf_document_projects", "pdf_documents"]);
  });
});
