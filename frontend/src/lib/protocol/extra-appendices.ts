// Further appendices of the researcher's own (20270316090000), such as grading scales or a classification the study uses, stored in
// protocol_versions.extra_appendices as [{ title, text }]. The protocol document adds each after the standard appendices, under its
// own numbered heading. A picture or a scanned scale is added in Writing, under the appendix's heading.

export type ExtraAppendix = { title: string; text: string };
export const MAX_EXTRA_APPENDICES = 15;

/** The stored appendices as a clean list. With `keepEmpty`, one still being typed is kept. */
export function cleanExtraAppendices(raw: unknown, keepEmpty = false): ExtraAppendix[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtraAppendix[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const text = typeof o.text === "string" ? o.text.replace(/\r\n?/g, "\n").trim().slice(0, 20000) : "";
    if (!title && !text && !keepEmpty) continue;
    out.push({ title, text });
    if (out.length >= MAX_EXTRA_APPENDICES) break;
  }
  return out;
}
