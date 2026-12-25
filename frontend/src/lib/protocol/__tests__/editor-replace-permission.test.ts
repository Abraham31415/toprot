import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Editors may write a project's content (can_write_study: owner or editor; the protocol page lets them edit). The text sections
// save through save_protocol_section, which checks can_write_study. Objectives and variables save through replace_protocol_*.
const dir = path.resolve(__dirname, "../../../../../supabase/migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

/** The body of the newest CREATE OR REPLACE of a function across the migrations, in file order. */
function latestDefinition(name: string): string {
  let body = "";
  for (const f of files) {
    const sql = readFileSync(path.join(dir, f), "utf8");
    const re = new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`, "gi");
    for (const m of sql.matchAll(re)) body = m[0];
  }
  return body;
}

describe("editors can save objectives and variables", () => {
  it("save_protocol_section lets editors write (baseline)", () => {
    expect(latestDefinition("save_protocol_section")).toMatch(/can_write_study/);
  });
  for (const fn of ["replace_protocol_objectives", "replace_protocol_variables"]) {
    it(`${fn} checks can_write_study, not is_study_owner`, () => {
      const body = latestDefinition(fn);
      expect(body).not.toBe("");
      expect(body).toMatch(/can_write_study\(v_study_id\)/);
      expect(body).not.toMatch(/is_study_owner/);
    });
  }
});
