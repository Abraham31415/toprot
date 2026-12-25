import { cleanCites, type FieldCite } from "./background-cites";

// The protocol's front sections, built from short fields (reorganisation plan, PR 6). The protocol builder asks for the parts one at a
// time; the full protocol download joins them into three sections: Background (the burden, then what is already known), Problem
// statement (the problem, then the gap) and Justification. Stored in protocol_versions.background as { field: text, refs: { field:
// [study reference ids] }, cites: { field: [{ s: sentence, ids }] } }; scope of the study is its own column. `cites` says which
// sentence each reference supports (lib/protocol/background-cites.ts), so each citation is placed inside its own sentence.

export const BACKGROUND_FIELDS = [
  { key: "burden_global", label: "Burden worldwide", required: false, rows: 3, hint: "How common or serious the problem is worldwide, with figures and their sources." },
  { key: "burden_regional", label: "Burden in the region", required: false, rows: 3, hint: "The same for your region, for example sub-Saharan Africa or East Africa." },
  { key: "burden_local", label: "Burden locally", required: false, rows: 3, hint: "The same for your country or study site." },
  { key: "known", label: "What is already known", required: true, rows: 5, hint: "The main findings of earlier studies on this question." },
  { key: "problem", label: "The problem", required: true, rows: 4, hint: "What is going wrong, for whom, and what it costs patients or the health system." },
  { key: "gap", label: "The gap", required: true, rows: 3, hint: "What earlier studies have not answered, or not answered here." },
  { key: "justification", label: "Why this study is needed", required: true, rows: 4, hint: "What the results will change, and who will use them." },
] as const;

export type BackgroundKey = (typeof BACKGROUND_FIELDS)[number]["key"];
export type Background = Partial<Record<BackgroundKey, string>> & {
  refs?: Partial<Record<BackgroundKey, string[]>>;
  /** Fields drafted by the AI and not yet accepted: the mark of the drafted text. The AI label shows while the text is unchanged. */
  ai?: Partial<Record<BackgroundKey, string>>;
  /** For each part, the sentences that cite references and which ones, so each citation goes inside the sentence it supports. */
  cites?: Partial<Record<BackgroundKey, FieldCite[]>>;
};

const KEYS = new Set<string>(BACKGROUND_FIELDS.map((f) => f.key));
const MAX_TEXT = 20000;
const MAX_REFS = 50;

/** Stored background as a clean object: known keys with non-empty text, and reference ids as unique strings. */
export function cleanBackground(raw: unknown): Background {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: Background = {};
  for (const k of KEYS) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) out[k as BackgroundKey] = v.slice(0, MAX_TEXT);
  }
  if (r.refs && typeof r.refs === "object" && !Array.isArray(r.refs)) {
    const refs: Partial<Record<BackgroundKey, string[]>> = {};
    for (const [k, v] of Object.entries(r.refs as Record<string, unknown>)) {
      if (!KEYS.has(k) || !Array.isArray(v)) continue;
      const ids = [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))].slice(0, MAX_REFS);
      if (ids.length) refs[k as BackgroundKey] = ids;
    }
    if (Object.keys(refs).length) out.refs = refs;
  }
  if (r.ai && typeof r.ai === "object" && !Array.isArray(r.ai)) {
    const ai: Partial<Record<BackgroundKey, string>> = {};
    for (const [k, v] of Object.entries(r.ai as Record<string, unknown>)) {
      if (KEYS.has(k) && typeof v === "string" && /^[0-9a-z]{1,16}$/.test(v)) ai[k as BackgroundKey] = v;
    }
    if (Object.keys(ai).length) out.ai = ai;
  }
  if (r.cites && typeof r.cites === "object" && !Array.isArray(r.cites)) {
    const cites: Partial<Record<BackgroundKey, FieldCite[]>> = {};
    for (const [k, v] of Object.entries(r.cites as Record<string, unknown>)) {
      if (!KEYS.has(k)) continue;
      const list = cleanCites(v);
      if (list.length) cites[k as BackgroundKey] = list;
    }
    if (Object.keys(cites).length) out.cites = cites;
  }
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
export const isAiDraft = (bg: Background, k: BackgroundKey): boolean => !!bg.ai?.[k] && !!bg[k] && bg.ai[k] === textMark(bg[k]!);

/** Which part of the world a field's papers are about: the burden fields have a fixed scope, the others any. */
export type PaperScope = "world" | "region" | "country";
export const FIELD_SCOPE: Partial<Record<BackgroundKey, PaperScope>> = { burden_global: "world", burden_regional: "region", burden_local: "country" };

/** What the AI drafts for each field, from the project's papers only. `{region}` and `{country}` are filled from the first study site. */
export const FIELD_BRIEF: Record<BackgroundKey, { draft: string; search: string }> = {
  burden_global: { draft: "How common or serious the problem is worldwide: prevalence, incidence, mortality, disability or cost, with the figures the papers give.", search: "prevalence burden global" },
  burden_regional: { draft: "How common or serious the problem is in {region}, with the figures the papers give for that region or its countries.", search: "prevalence burden" },
  burden_local: { draft: "How common or serious the problem is in {country}, with the figures the papers give for that country.", search: "prevalence" },
  known: { draft: "What earlier studies on this question found: designs, settings and main results.", search: "" },
  problem: { draft: "The problem: what is going wrong, for whom, and what it costs patients or the health system.", search: "outcomes impact" },
  gap: { draft: "What earlier studies have not answered, or not answered in this setting, given the study's objectives.", search: "" },
  justification: { draft: "Why this study is needed: what its results will change and who will use them.", search: "" },
};

export type FrontSection = { key: "background" | "problem_statement" | "justification"; title: string; parts: { field: BackgroundKey; text: string; refs: string[]; cites: FieldCite[] }[] };

const SECTION_PARTS: { key: FrontSection["key"]; title: string; fields: BackgroundKey[] }[] = [
  { key: "background", title: "Background", fields: ["burden_global", "burden_regional", "burden_local", "known"] },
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
