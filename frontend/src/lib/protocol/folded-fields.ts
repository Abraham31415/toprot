// Fields the protocol builder no longer asks for separately (Dec 2026, shorter path to the protocol): the short title, data sources
// and primary analysis. A draft that still holds text in data sources or primary analysis shows it inside the box that now covers it,
// so nothing is lost, and the next save stores it there and empties the old field. Locked versions keep their fields as they were.

/** `main` with `extra` added after it as its own labelled paragraph, or `extra` alone when `main` is empty. */
export function foldText(main: string | null | undefined, extra: string | null | undefined, label: string): string {
  const m = (main ?? "").trim(), x = (extra ?? "").trim();
  if (!x) return main ?? "";
  if (!m) return x;
  // Already folded in (the same text was saved there before): leave it.
  if (m.includes(x)) return m;
  return `${m}\n\n${label}: ${x}`;
}
