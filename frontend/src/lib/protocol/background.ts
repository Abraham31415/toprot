import { cleanCites, partParagraphs, splitSentences, type FieldCite } from "./background-cites";

// The protocol's front sections, built from short fields (reorganisation plan, PR 6). The protocol builder asks for the parts one at a
// time; the full protocol download joins them into three sections: Background (the burden, then what is already known), Problem
// statement (the problem, then the gap) and Justification. Stored in protocol_versions.background as { field: text, refs: { field:
// [study reference ids] }, cites: { field: [{ s: sentence, ids }] } }; scope of the study is its own column. `cites` says which
// sentence each reference supports (lib/protocol/background-cites.ts), so each citation is placed inside its own sentence.

export const BACKGROUND_FIELDS = [
  { key: "burden", label: "Burden of the problem", required: false, rows: 5, hint: "How common or serious the problem is worldwide, in your region and locally, with figures and their sources." },
  { key: "known", label: "What is already known", required: true, rows: 5, hint: "The main findings of earlier studies on this question." },
  { key: "problem", label: "The problem", required: true, rows: 4, hint: "What is going wrong, for whom, and what it costs patients or the health system." },
  { key: "gap", label: "The gap", required: true, rows: 3, hint: "What earlier studies have not answered, or not answered here." },
  { key: "justification", label: "Why this study is needed", required: true, rows: 4, hint: "What the results will change, and who will use them." },
] as const;

/**
 * The three burden boxes earlier protocols had (worldwide, in the region, locally), now one "Burden of the problem" box. Stored
 * protocols keep them until the Background section is next saved; foldBurden joins them, in that order, into the one box.
 */
export const LEGACY_BURDEN = ["burden_global", "burden_regional", "burden_local"] as const;
type LegacyBurdenKey = (typeof LEGACY_BURDEN)[number];

export type BackgroundKey = (typeof BACKGROUND_FIELDS)[number]["key"];
type StoredKey = BackgroundKey | LegacyBurdenKey;
export type Background = Partial<Record<StoredKey, string>> & {
  refs?: Partial<Record<StoredKey, string[]>>;
  /** Fields drafted by the AI and not yet accepted: the mark of the drafted text. The AI label shows while the text is unchanged. */
  ai?: Partial<Record<StoredKey, string>>;
  /** For each part, the sentences that cite references and which ones, so each citation goes inside the sentence it supports. */
  cites?: Partial<Record<StoredKey, FieldCite[]>>;
};

const KEYS = new Set<string>([...BACKGROUND_FIELDS.map((f) => f.key), ...LEGACY_BURDEN]);
const MAX_TEXT = 20000;
const MAX_REFS = 50;

/** Stored background as a clean object: known keys with non-empty text, and reference ids as unique strings. */
export function cleanBackground(raw: unknown): Background {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: Background = {};
  for (const k of KEYS) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) out[k as StoredKey] = v.slice(0, MAX_TEXT);
  }
  if (r.refs && typeof r.refs === "object" && !Array.isArray(r.refs)) {
    const refs: Partial<Record<StoredKey, string[]>> = {};
    for (const [k, v] of Object.entries(r.refs as Record<string, unknown>)) {
      if (!KEYS.has(k) || !Array.isArray(v)) continue;
      const ids = [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))].slice(0, MAX_REFS);
      if (ids.length) refs[k as StoredKey] = ids;
    }
    if (Object.keys(refs).length) out.refs = refs;
  }
  if (r.ai && typeof r.ai === "object" && !Array.isArray(r.ai)) {
    const ai: Partial<Record<StoredKey, string>> = {};
    for (const [k, v] of Object.entries(r.ai as Record<string, unknown>)) {
      if (KEYS.has(k) && typeof v === "string" && /^[0-9a-z]{1,16}$/.test(v)) ai[k as StoredKey] = v;
    }
    if (Object.keys(ai).length) out.ai = ai;
  }
  if (r.cites && typeof r.cites === "object" && !Array.isArray(r.cites)) {
    const cites: Partial<Record<StoredKey, FieldCite[]>> = {};
    for (const [k, v] of Object.entries(r.cites as Record<string, unknown>)) {
      if (!KEYS.has(k)) continue;
      const list = cleanCites(v);
      if (list.length) cites[k as StoredKey] = list;
    }
    if (Object.keys(cites).length) out.cites = cites;
  }
  return out;
}

/**
 * The background with an earlier protocol's three burden boxes joined into the one "Burden of the problem" box: their texts in order
 * (worldwide, region, local) as separate paragraphs, their references together, and their citation anchors kept, so no text or
 * citation is lost. A reference a box cited without saying which sentence stays at the end of that box's own paragraph, as before.
 * A background that already has the one box, or none of the three, comes back unchanged.
 */
export function foldBurden(bg: Background): Background {
  const filled = LEGACY_BURDEN.filter((k) => bg[k]?.trim());
  const hasLegacy = LEGACY_BURDEN.some((k) => bg[k] !== undefined || bg.refs?.[k] || bg.cites?.[k] || bg.ai?.[k]);
  if (!hasLegacy) return bg;
  const out: Background = { ...bg, refs: { ...bg.refs }, cites: { ...bg.cites }, ai: { ...bg.ai } };
  if (!bg.burden?.trim() && filled.length) {
    out.burden = filled.map((k) => bg[k]!.trim()).join("\n\n");
    const refs: string[] = [];
    const cites: FieldCite[] = [];
    for (const k of filled) {
      const own = bg.refs?.[k] ?? [];
      const anchored = bg.cites?.[k] ?? [];
      refs.push(...own);
      cites.push(...anchored);
      const loose = own.filter((id) => !anchored.some((c) => c.ids.includes(id)));
      const paras = partParagraphs(bg[k]!);
      const last = paras.length ? splitSentences(paras[paras.length - 1]).pop() : undefined;
      if (loose.length && last) cites.push({ s: last, ids: loose });
    }
    if (refs.length) out.refs!.burden = [...new Set(refs)];
    if (cites.length) out.cites!.burden = cites;
    // One box drafted by the AI and never edited keeps its label; joined boxes are the author's to check again.
    if (filled.length === 1 && isAiDraft(bg, filled[0])) out.ai!.burden = textMark(out.burden);
  }
  for (const k of LEGACY_BURDEN) { delete out[k]; delete out.refs![k]; delete out.cites![k]; delete out.ai![k]; }
  if (!Object.keys(out.refs!).length) delete out.refs;
  if (!Object.keys(out.cites!).length) delete out.cites;
  if (!Object.keys(out.ai!).length) delete out.ai;
  return out;
}

/** A short mark of a text (FNV-1a), stored with an AI draft so its label goes once the text is edited. */
export function textMark(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text.replace(/\s+/g, " ").trim()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Whether a field still holds the AI's draft, unedited and not accepted. */
export const isAiDraft = (bg: Background, k: StoredKey): boolean => !!bg.ai?.[k] && !!bg[k] && bg.ai[k] === textMark(bg[k]!);

/** Which part of the world a field's papers are about. */
export type PaperScope = "world" | "region" | "country";
/** No part has a fixed scope now that the burden is one box: Find papers asks worldwide, region or country each time. */
export const FIELD_SCOPE: Partial<Record<BackgroundKey, PaperScope>> = {};

/** What the AI drafts for each field, from the project's papers only. `{region}` and `{country}` are filled from the first study site. */
export const FIELD_BRIEF: Record<BackgroundKey, { draft: string; search: string }> = {
  burden: { draft: "How common or serious the problem is worldwide, then in {region}, then in {country}: prevalence, incidence, mortality, disability or cost, with the figures the papers give for each, leaving out any level the papers say nothing about.", search: "prevalence burden" },
  known: { draft: "What earlier studies on this question found: designs, settings and main results.", search: "" },
  problem: { draft: "The problem: what is going wrong, for whom, and what it costs patients or the health system.", search: "outcomes impact" },
  gap: { draft: "What earlier studies have not answered, or not answered in this setting, given the study's objectives.", search: "" },
  justification: { draft: "Why this study is needed: what its results will change and who will use them.", search: "" },
};

export type FrontSection = { key: "background" | "problem_statement" | "justification"; title: string; parts: { field: StoredKey; text: string; refs: string[]; cites: FieldCite[] }[] };

// A protocol not saved since the burden became one box still has the three; its document reads as it did.
const SECTION_PARTS: { key: FrontSection["key"]; title: string; fields: StoredKey[] }[] = [
  { key: "background", title: "Background", fields: ["burden", ...LEGACY_BURDEN, "known"] },
  { key: "problem_statement", title: "Problem statement", fields: ["problem", "gap"] },
  { key: "justification", title: "Justification", fields: ["justification"] },
];

/**
 * The three front sections, each made of its filled fields in order, as paragraphs with the references they cite. A section with no
 * filled field is left out, so an older protocol with none of these fields gives no empty headings.
 */
export function frontSections(raw: unknown): FrontSection[] {
  const bg = cleanBackground(raw);
  return SECTION_PARTS.map((s) => ({
    key: s.key,
    title: s.title,
    parts: s.fields.filter((f) => bg[f]).map((f) => ({ field: f, text: bg[f]!.trim(), refs: bg.refs?.[f] ?? [], cites: bg.cites?.[f] ?? [] })),
  })).filter((s) => s.parts.length > 0);
}

/** The required fields still empty, by label, for completion. */
export function missingBackground(raw: unknown): string[] {
  const bg = cleanBackground(raw);
  return BACKGROUND_FIELDS.filter((f) => f.required && !bg[f.key]).map((f) => f.label.toLowerCase());
}
