// "Send to Writing" from Data Studio: the text and the results it is about wait in this browser tab's session storage until the
// manuscript opens, and the editor then adds them at the end (after saving a version), so the normal save and History apply.
// Only this tab can read it, and it is removed as soon as it is used.

export type QueuedResults = { text: string; analyses: { id: string; tables: number }[] };

const KEY = (manuscriptId: string) => `toprot:to-writing:${manuscriptId}`;
const MAX_TEXT = 12000;

export function queueForWriting(manuscriptId: string, q: QueuedResults, store: Pick<Storage, "setItem"> = sessionStorage): void {
  store.setItem(KEY(manuscriptId), JSON.stringify({ text: q.text.slice(0, MAX_TEXT), analyses: q.analyses.slice(0, 6) }));
}

/** The queued results for this manuscript, removed as they are read. Anything malformed is dropped. */
export function takeQueued(manuscriptId: string, store: Pick<Storage, "getItem" | "removeItem"> = sessionStorage): QueuedResults | null {
  const raw = store.getItem(KEY(manuscriptId));
  if (!raw) return null;
  store.removeItem(KEY(manuscriptId));
  try {
    const v = JSON.parse(raw) as Partial<QueuedResults>;
    const text = typeof v.text === "string" ? v.text.slice(0, MAX_TEXT) : "";
    const analyses = Array.isArray(v.analyses)
      ? v.analyses.filter((a) => a && typeof a.id === "string" && /^[0-9a-f-]{36}$/i.test(a.id)).map((a) => ({ id: a.id, tables: Math.max(0, Math.min(8, Math.floor(Number(a.tables) || 0))) })).slice(0, 6)
      : [];
    return text.trim() || analyses.length ? { text, analyses } : null;
  } catch { return null; }
}

/** The text as paragraphs: blank lines separate them. */
export function textParagraphs(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
}
