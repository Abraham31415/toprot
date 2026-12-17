/**
 * The baseline for a compare-and-set protocol save: the values the database holds for `keys`, exactly as stored.
 *
 * It must come from the stored row, never from the form. The forms show an empty field as "" while the database holds NULL for a field
 * nobody has filled in yet; a baseline taken from the form says "" where the database says NULL, so the server concludes someone else
 * changed the field and refuses the save, even when the author is the only editor.
 */
export function storedValues(row: object, keys: readonly string[]): Record<string, unknown> {
  const stored = row as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, stored[k] ?? null]));
}
