import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORMAT_ENTITLEMENT } from "@/lib/datastudio/write";

// The rows behind "Exports" on the admin Data collection page. The database here only keeps what it is given.
const db = vi.hoisted(() => ({ rows: [] as { table: string; row: unknown }[], down: false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      insert: async (row: unknown) => {
        if (db.down) throw new Error("The database cannot be reached.");
        db.rows.push({ table, row });
        return { error: null };
      },
    }),
  }),
}));

const { recordExport } = await import("../export-event");

/** The dataset formats of the export menu, and the charts and scripts that Data Studio exports as well. */
const DATA_STUDIO = [...new Set<string>([...Object.values(FORMAT_ENTITLEMENT), "svg", "png", "python"])];

beforeEach(() => { db.rows = []; db.down = false; });

describe("export events", () => {
  for (const format of DATA_STUDIO) {
    it(`counts a Data Studio export: ${format}`, async () => {
      await recordExport("u1", "data_studio", format);
      expect(db.rows).toEqual([{ table: "product_events", row: { event: "export", user_id: "u1", authenticated: true, props: { area: "data_studio", format } } }]);
    });
  }

  for (const format of ["xlsform", "redcap", "codebook", "docx"]) {
    it(`counts a questionnaire export by a signed-out visitor: ${format}`, async () => {
      await recordExport(null, "questionnaire", format);
      expect(db.rows).toEqual([{ table: "product_events", row: { event: "export", user_id: null, authenticated: false, props: { area: "questionnaire", format } } }]);
    });
  }

  it("does not store a made-up format", async () => {
    for (const format of ["parrot", "XLSX", "", "toString", "__proto__"]) await recordExport("u1", "data_studio", format);
    expect(db.rows).toEqual([]);
  });

  it("never stops an export when the count cannot be stored", async () => {
    db.down = true;
    await expect(recordExport("u1", "data_studio", "csv")).resolves.toBeUndefined();
  });
});
