import { describe, expect, it } from "vitest";
import { clearDraft, draftKey, isDefault, readDraft, writeDraft } from "../draft";
import type { Field } from "../types";

const fields: Field[] = [
  { id: "title", label: "Title", kind: "text", default: "Example" },
  { id: "rows", label: "Rows", kind: "rows", default: "[]" },
];

function memory() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe("tool drafts kept in the browser", () => {
  it("saves per tool and restores the inputs over the defaults", () => {
    const s = memory();
    expect(writeDraft(s, "questionnaire-builder", fields, { title: "My survey", rows: '[{"text":"Age"}]' })).toBe(true);
    expect([...s.m.keys()]).toEqual([draftKey("questionnaire-builder")]);
    expect(readDraft(s, "questionnaire-builder", fields)).toEqual({ title: "My survey", rows: '[{"text":"Age"}]' });
    expect(readDraft(s, "another-tool", fields)).toBeNull();
  });
  it("drops the draft when the inputs are back to the example, and on start again", () => {
    const s = memory();
    writeDraft(s, "t", fields, { title: "Changed", rows: "[]" });
    writeDraft(s, "t", fields, { title: "Example", rows: "[]" });
    expect(s.m.size).toBe(0);
    writeDraft(s, "t", fields, { title: "Changed", rows: "[]" });
    clearDraft(s, "t");
    expect(readDraft(s, "t", fields)).toBeNull();
  });
  it("ignores fields the tool no longer has, non-text values and damaged storage", () => {
    const s = memory();
    s.setItem(draftKey("t"), JSON.stringify({ values: { title: "Kept", gone: "x", rows: 5 } }));
    expect(readDraft(s, "t", fields)).toEqual({ title: "Kept", rows: "[]" });
    s.setItem(draftKey("t"), "{not json");
    expect(readDraft(s, "t", fields)).toBeNull();
    s.setItem(draftKey("t"), JSON.stringify({ values: ["a"] }));
    expect(readDraft(s, "t", fields)).toBeNull();
  });
  it("survives storage that throws or is missing", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(readDraft(broken, "t", fields)).toBeNull();
    expect(writeDraft(broken, "t", fields, { title: "x", rows: "[]" })).toBe(false);
    expect(() => clearDraft(broken, "t")).not.toThrow();
    expect(readDraft(null, "t", fields)).toBeNull();
    expect(writeDraft(undefined, "t", fields, { title: "x", rows: "[]" })).toBe(false);
  });
  it("knows when inputs equal the example", () => {
    expect(isDefault(fields, { title: "Example", rows: "[]" })).toBe(true);
    expect(isDefault(fields, { title: "Example", rows: "[{}]" })).toBe(false);
  });
});
