import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminDb } from "@/lib/admin/__tests__/db-harness";
import { makeHelpers } from "@/lib/collab/__tests__/helpers";

// 20270317090000_variable_groups.sql: protocol_variables.variable_group, saved by replace_protocol_variables, for the conceptual
// framework's group boxes.
let db: AdminDb;
const { person, project, asWrite } = makeHelpers(() => db);

beforeAll(async () => { db = await AdminDb.create(); }, 120_000);
afterAll(async () => { await db.close(); });

const versionOf = async (study: string) =>
  (await db.pool.query("select id from public.protocol_versions where study_id = $1 and status = 'draft'", [study])).rows[0].id as string;
const V = (name: string, slug: string, group?: unknown) => ({ variable_name: name, variable_slug: slug, variable_type: "text", role: "exposure", ...(group === undefined ? {} : { variable_group: group }) });

describe("variable groups", () => {
  it("saves each variable's group, trimmed, with an empty or missing group as none", async () => {
    const owner = await person("Owner");
    const version = await versionOf(await project(owner.id));
    await asWrite(owner.id, "select public.replace_protocol_variables($1, $2::jsonb)",
      [version, JSON.stringify([V("Age", "age", "  Host factors "), V("Fumes", "fumes", "   "), V("Sex", "sex"), V("Long", "long", "x".repeat(120))])]);
    const rows = (await db.pool.query("select variable_slug, variable_group from public.protocol_variables where protocol_version_id = $1 order by display_order", [version])).rows;
    expect(rows).toEqual([
      { variable_slug: "age", variable_group: "Host factors" },
      { variable_slug: "fumes", variable_group: null },
      { variable_slug: "sex", variable_group: null },
      { variable_slug: "long", variable_group: "x".repeat(80) },
    ]);
  });

  it("refuses a group over 80 characters written directly, and runs again safely", async () => {
    const owner = await person("Owner");
    const version = await versionOf(await project(owner.id));
    await asWrite(owner.id, "select public.replace_protocol_variables($1, $2::jsonb)", [version, JSON.stringify([V("Age", "age")])]);
    await expect(db.pool.query("update public.protocol_variables set variable_group = $2 where protocol_version_id = $1", [version, "y".repeat(81)]))
      .rejects.toThrow(/variable_group_check/);
    const sql = readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/20270317090000_variable_groups.sql"), "utf8");
    await db.pool.query(sql);
    await db.pool.query(sql);
  });
});
