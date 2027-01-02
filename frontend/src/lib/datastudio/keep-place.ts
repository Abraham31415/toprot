// Where the person is in Data Studio, kept across a page reload. A phone can reload a page on its own, and a page open while ToProt
// is updated reloads on its next request, so a reload must not drop someone back on the data grid or lose an AI plan they paid for.
// The section and the open side panel go in the address (replaced, never a new history entry), and Analyse with AI's proposals go
// in this tab's session storage for this dataset version. Pure apart from the storage passed in, for tests.

export const SECTION_IDS = ["data", "analyze", "visualize", "results"] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export type SidePanel = "prepare" | "analyse" | null;
export type Place = { section: SectionId; panel: SidePanel };

/** The place an address names. Anything unknown is the start: the data, with no panel. A panel only opens in its own section. */
export function readPlace(search: string): Place {
  const q = new URLSearchParams(search);
  // The AI Research Analyst was a section of its own; it now sits under each result, in Results and Reporting.
  const raw = q.get("section"), s = raw === "ai" ? "results" : raw, section = (SECTION_IDS as readonly string[]).includes(s ?? "") ? (s as SectionId) : "data";
  const p = q.get("panel"), panel: SidePanel = p === "analyse" && section === "analyze" ? "analyse" : p === "prepare" && section === "data" ? "prepare" : null;
  return { section, panel };
}

/** The address's query with this place in it, keeping every other parameter. The start leaves no parameter behind. */
export function placeSearch(search: string, place: Place): string {
  const q = new URLSearchParams(search);
  if (place.section === "data") q.delete("section"); else q.set("section", place.section);
  if (place.panel) q.set("panel", place.panel); else q.delete("panel");
  const s = q.toString();
  return s ? `?${s}` : "";
}

// --- Analyse with AI's proposals --------------------------------------------------------------------------------------------------

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** A kept plan older than this is not brought back: the data or the protocol may have changed since. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const key = (versionId: string) => `toprot:analyse:${versionId}`;

export type Kept<T> = { at: number; value: T };

export function keep<T>(store: Store | null, versionId: string, value: T | null, now = Date.now()): void {
  if (!store) return;
  try {
    if (value === null) store.removeItem(key(versionId));
    else store.setItem(key(versionId), JSON.stringify({ at: now, value } satisfies Kept<T>));
  } catch { /* storage full or blocked: the plan is only not kept */ }
}

/** The plan kept for this version, if it is recent and passes `valid`. A broken or stale entry is removed. */
export function kept<T>(store: Store | null, versionId: string, valid: (x: unknown) => x is T, now = Date.now()): T | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key(versionId));
    if (!raw) return null;
    const x = JSON.parse(raw) as Partial<Kept<unknown>>;
    if (typeof x.at === "number" && now - x.at >= 0 && now - x.at < MAX_AGE_MS && valid(x.value)) return x.value;
    store.removeItem(key(versionId));
  } catch { /* unreadable: treated as nothing kept */ }
  return null;
}
