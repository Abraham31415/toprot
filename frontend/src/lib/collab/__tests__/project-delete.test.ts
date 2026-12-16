import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { projectDeleteError, purgeDueProjects, purgeProject } from "@/lib/collab/project-delete";

type Call = { fn: string; args: unknown };

function fakeDb(opts: { files?: { bucket: string; name: string }[]; due?: string[]; failBucket?: string; purgeResult?: boolean }) {
  const calls: Call[] = [];
  const removed: Record<string, string[][]> = {};
  const db = {
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args });
      if (fn === "study_purge_files") return { data: opts.files ?? [], error: null };
      if (fn === "study_purge") return { data: opts.purgeResult ?? true, error: null };
      if (fn === "study_purge_due") return { data: opts.due ?? [], error: null };
      return { data: null, error: { message: "unexpected" } };
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (names: string[]) => {
          (removed[bucket] ??= []).push(names);
          return bucket === opts.failBucket ? { data: null, error: { message: "boom" } } : { data: [], error: null };
        },
      }),
    },
  };
  return { db: db as unknown as SupabaseClient, calls, removed };
}

describe("purgeProject", () => {
  it("removes the files bucket by bucket, in batches of 100, then the records", async () => {
    const files = [
      ...Array.from({ length: 150 }, (_, i) => ({ bucket: "protocol-outputs", name: `s/${i}` })),
      { bucket: "ds-data", name: "s/d/x.json.gz" },
    ];
    const f = fakeDb({ files });
    expect(await purgeProject(f.db, "s")).toBe(true);
    expect(f.removed["protocol-outputs"].map((b) => b.length)).toEqual([100, 50]);
    expect(f.removed["ds-data"]).toEqual([["s/d/x.json.gz"]]);
    expect(f.calls.map((c) => c.fn)).toEqual(["study_purge_files", "study_purge"]);
  });

  it("leaves the records alone when a file cannot be removed, so the daily job can try again", async () => {
    const f = fakeDb({ files: [{ bucket: "ds-data", name: "a" }], failBucket: "ds-data" });
    expect(await purgeProject(f.db, "s")).toBe(false);
    expect(f.calls.map((c) => c.fn)).toEqual(["study_purge_files"]);
  });

  it("reports a project that was not purged", async () => {
    expect(await purgeProject(fakeDb({ purgeResult: false }).db, "s")).toBe(false);
  });
});

describe("purgeDueProjects", () => {
  it("purges each due project and counts the outcome", async () => {
    const f = fakeDb({ due: ["a", "b"] });
    expect(await purgeDueProjects(f.db)).toEqual({ purged: 2, failed: 0 });
    const g = fakeDb({ due: ["a"], files: [{ bucket: "x", name: "y" }], failBucket: "x" });
    expect(await purgeDueProjects(g.db)).toEqual({ purged: 0, failed: 1 });
  });
});

describe("projectDeleteError", () => {
  it("turns database codes into words", () => {
    expect(projectDeleteError("title_mismatch")).toMatch(/title exactly/);
    expect(projectDeleteError("plan_project_limit")).toMatch(/project limit/);
    expect(projectDeleteError("something else")).toMatch(/Try again/);
  });
});
