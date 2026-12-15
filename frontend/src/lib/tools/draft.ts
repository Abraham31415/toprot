import type { Field } from "./types";

// A tool's inputs kept in this browser (localStorage), one entry per tool, so a reload or a phone discarding the tab does not
// lose them. Nothing leaves the device. Storage can be blocked, full or cleared at any time, so every access is guarded and
// the tool simply starts from its example when nothing usable is stored.

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const draftKey = (slug: string) => `toprot:tool-draft:${slug}`;
const MAX_CHARS = 500_000;

export const defaultValues = (fields: Field[]): Record<string, string> => Object.fromEntries(fields.map((f) => [f.id, f.default]));

/** True when every input equals the tool's example. */
export const isDefault = (fields: Field[], values: Record<string, string>) => fields.every((f) => (values[f.id] ?? f.default) === f.default);

/**
 * The stored inputs laid over the defaults. Only the tool's current fields are taken, and only text values, so a draft saved
 * before a field was added or removed still loads. Returns null when nothing usable is stored.
 */
export function readDraft(storage: StorageLike | null | undefined, slug: string, fields: Field[]): Record<string, string> | null {
  let raw: string | null = null;
  try { raw = storage?.getItem(draftKey(slug)) ?? null; } catch { return null; }
  if (!raw) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  const saved = (data as { values?: unknown })?.values;
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  const out = defaultValues(fields);
  let any = false;
  for (const f of fields) {
    const v = (saved as Record<string, unknown>)[f.id];
    if (typeof v === "string") { out[f.id] = v; any = true; }
  }
  return any ? out : null;
}

/** Saves the inputs, or removes the draft when they are back to the example. Returns false when storage refused. */
export function writeDraft(storage: StorageLike | null | undefined, slug: string, fields: Field[], values: Record<string, string>): boolean {
  if (!storage) return false;
  try {
    if (isDefault(fields, values)) { storage.removeItem(draftKey(slug)); return true; }
    const text = JSON.stringify({ v: 1, savedAt: new Date().toISOString(), values: Object.fromEntries(fields.map((f) => [f.id, values[f.id] ?? f.default])) });
    if (text.length > MAX_CHARS) return false;
    storage.setItem(draftKey(slug), text);
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(storage: StorageLike | null | undefined, slug: string) {
  try { storage?.removeItem(draftKey(slug)); } catch { /* storage unavailable */ }
}

/** window.localStorage, or null where reading it throws (private modes, blocked cookies) or there is no window. */
export function browserStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}
