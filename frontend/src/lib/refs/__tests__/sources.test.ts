import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SOURCE_ORDER } from "@/lib/literature/types";
import { refToRowFields } from "../convert";
import { REFERENCE_SOURCES, REFERENCE_SOURCE_LABEL, isSourceCheckError, referenceSaveError, referenceSource } from "../sources";

const MIGRATIONS = path.resolve(__dirname, "../../../../../supabase/migrations");

/** The values allowed by the newest migration that defines study_references_source_check. */
function allowedByDatabase(): string[] {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  let last = "";
  for (const f of files) {
    const sql = readFileSync(path.join(MIGRATIONS, f), "utf8");
    const m = /add constraint study_references_source_check\s+check\s*\(([^;]*)\);/i.exec(sql);
    if (m) last = m[1];
  }
  return [...last.matchAll(/'([a-z]+)'/g)].map((x) => x[1]);
}

describe("reference sources", () => {
  it("lets every Literature Explorer database be saved to a project", () => {
    for (const s of SOURCE_ORDER) expect(REFERENCE_SOURCES).toContain(s);
  });
  it("matches what the database accepts", () => {
    expect(allowedByDatabase().sort()).toEqual([...REFERENCE_SOURCES].sort());
  });
  it("has a label for each source", () => {
    for (const s of REFERENCE_SOURCES) expect(REFERENCE_SOURCE_LABEL[s]).toBeTruthy();
    expect(REFERENCE_SOURCE_LABEL.europepmc).toBe("Europe PMC");
  });
  it("keeps known sources and turns anything else into an imported reference", () => {
    expect(referenceSource("semanticscholar")).toBe("semanticscholar");
    expect(referenceSource("mendeley")).toBe("import");
    expect(referenceSource(undefined)).toBe("import");
    const ref = { type: "article-journal" as const, title: "T", authors: [] };
    expect(refToRowFields(ref, "europepmc").source).toBe("europepmc");
    expect(refToRowFields(ref, "all").source).toBe("import");
  });
  it("recognises the source check and words database errors plainly", () => {
    const check = { code: "23514", message: 'new row for relation "study_references" violates check constraint "study_references_source_check"' };
    expect(isSourceCheckError(check)).toBe(true);
    expect(isSourceCheckError({ code: "23514", message: "violates check constraint \"study_references_title_check\"" })).toBe(false);
    expect(isSourceCheckError(null)).toBe(false);
    for (const e of [check, { code: "23505", message: "duplicate key value" }, { code: "42501", message: "new row violates row-level security policy" }, { message: "fetch failed" }, { message: "weird" }, null]) {
      expect(referenceSaveError(e)).not.toMatch(/relation|constraint|study_references|policy/);
    }
    expect(referenceSaveError({ code: "23505", message: "duplicate key value" })).toMatch(/already in this project/);
  });
});
