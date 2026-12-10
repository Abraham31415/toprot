import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import { locateQuote } from "@/lib/pdf/qa";

// Screening helper. For each record the model suggests include, exclude or unsure at title and abstract, with a short reason that must
// name the review's own eligibility criteria (from the protocol) and copy the words of the title or abstract it relies on. This module
// checks both: a suggestion to include or exclude whose criteria or quote do not hold up is turned into "unsure". It never decides:
// the researcher accepts a suggestion with a click, and that click is an ordinary screening decision.

export type SuggestionKind = "include" | "exclude" | "unsure";
export type Criterion = { id: string; kind: "inclusion" | "exclusion"; text: string };
export type ScreenRecord = { n: number; referenceId: string; title: string; abstract: string };
export type Suggestion = {
  referenceId: string;
  suggestion: SuggestionKind;
  reason: string;
  /** Criterion ids (I1, E2, ...) the reason relies on, only ones that exist. */
  criteria: string[];
  /** The record's own words for the quoted span, or null. */
  quote: string | null;
  /** The model leaned towards include or exclude, but its reason did not hold up, so this is shown as unsure. */
  downgradedFrom?: "include" | "exclude";
};

/** Records per request. */
export const SUGGEST_BATCH = 10;
export const MAX_ABSTRACT = 3000;
export const MAX_REASON = 300;

/** The protocol's inclusion and exclusion criteria, numbered I1.. and E1.. in the order the protocol lists them. */
export function criteriaFrom(inclusion: unknown, exclusion: unknown): Criterion[] {
  const list = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 30);
  return [
    ...list(inclusion).map((text, i) => ({ id: `I${i + 1}`, kind: "inclusion" as const, text: text.slice(0, 500) })),
    ...list(exclusion).map((text, i) => ({ id: `E${i + 1}`, kind: "exclusion" as const, text: text.slice(0, 500) })),
  ];
}

/** Server only: the latest draft or registered protocol's eligibility criteria, read with the caller's session (row-level security). */
export async function reviewCriteria(db: SupabaseClient, studyId: string): Promise<Criterion[]> {
  const { data } = await db.from("protocol_versions").select("inclusion_criteria, exclusion_criteria").eq("study_id", studyId)
    .in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle();
  return data ? criteriaFrom(data.inclusion_criteria, data.exclusion_criteria) : [];
}

/** A short fingerprint of the criteria, stored with each suggestion so one made against older criteria is not shown as current. */
export function criteriaKey(criteria: Criterion[]): string {
  let h = 0x811c9dc5;
  for (const ch of criteria.map((c) => `${c.id}:${c.text}`).join("\n")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export const SUGGEST_SYSTEM = `You help a researcher screen records for a systematic or scoping review at title and abstract. You suggest; the researcher decides.

You are given the review's eligibility criteria, numbered I1, I2, ... (inclusion) and E1, E2, ... (exclusion), and numbered records, each a title and, when available, an abstract.

For each record:
- suggestion "include" only if the title and abstract show the record meets the inclusion criteria and no exclusion criterion applies.
- suggestion "exclude" only if the title or abstract clearly shows an exclusion criterion applies, or an inclusion criterion is clearly not met.
- otherwise "unsure", for example when there is no abstract or it does not say.
- criteria: the ids of the criteria your reason relies on. Use only the ids given.
- reason: one short sentence that names those criteria.
- quote: the exact words from the record's title or abstract that your reason relies on, copied verbatim (at least a few words). Empty if unsure and nothing applies.
Judge only from the record's own words and the criteria. Do not use outside knowledge about the paper.`;

export const SuggestSchema = z.object({
  records: z.array(z.object({
    record: z.number().int().describe("The record number."),
    suggestion: z.enum(["include", "exclude", "unsure"]),
    criteria: z.array(z.string()).max(8).describe("Ids of the criteria the reason relies on, e.g. I2 or E1."),
    reason: z.string().describe("One short sentence naming those criteria."),
    quote: z.string().describe("Exact words from the record's title or abstract that the reason relies on."),
  })).max(SUGGEST_BATCH * 2),
});
export type SuggestModelOutput = z.infer<typeof SuggestSchema>;

export function buildSuggestUser(criteria: Criterion[], records: ScreenRecord[]): string {
  const crit = criteria.map((c) => `${c.id} (${c.kind}): ${c.text}`).join("\n");
  const recs = records.map((r) => `[Record ${r.n}]\nTitle: ${r.title}\nAbstract: ${r.abstract.trim() ? r.abstract.slice(0, MAX_ABSTRACT) : "(no abstract)"}`).join("\n\n");
  return `Eligibility criteria:\n${crit}\n\n${wrapUntrusted(`Records:\n\n${recs}`)}`;
}

const clip = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`; };

/**
 * Checks each suggestion against the criteria and the record. Unknown criterion ids are removed. An include must cite an inclusion
 * criterion and no exclusion criterion; an exclude must cite at least one criterion; and both must quote words actually in the title or
 * abstract. A suggestion that fails is kept as "unsure" (with what the model leaned towards), never as a confident one. One per record.
 */
export function verifySuggestions(out: SuggestModelOutput, records: ScreenRecord[], criteria: Criterion[]): Suggestion[] {
  const known = new Map(criteria.map((c) => [c.id.toUpperCase(), c]));
  const hasInclusion = criteria.some((c) => c.kind === "inclusion");
  const byRecord = new Map<number, Suggestion>();
  for (const s of out.records) {
    const rec = records.find((r) => r.n === s.record);
    if (!rec || byRecord.has(rec.n)) continue;
    const ids = [...new Set(s.criteria.map((x) => x.trim().toUpperCase()).filter((x) => known.has(x)))];
    const cited = ids.map((x) => known.get(x)!);
    const quote = s.quote.trim() ? locateQuote(`${rec.title}\n${rec.abstract}`, s.quote) : null;
    let ok = true;
    if (s.suggestion === "include") ok = !!quote && !cited.some((c) => c.kind === "exclusion") && (!hasInclusion || cited.some((c) => c.kind === "inclusion"));
    if (s.suggestion === "exclude") ok = !!quote && cited.length > 0;
    const reason = clip(s.reason, MAX_REASON) || "No reason given.";
    byRecord.set(rec.n, {
      referenceId: rec.referenceId, suggestion: ok ? s.suggestion : "unsure", reason, criteria: ids, quote,
      ...(!ok && s.suggestion !== "unsure" ? { downgradedFrom: s.suggestion } : {}),
    });
  }
  return records.map((r) => byRecord.get(r.n)).filter((x): x is Suggestion => !!x);
}

/** What accepting a suggestion records at title and abstract. "Unsure" becomes Maybe, so the record stays visible for a decision. */
export const ACCEPT_AS = { include: "include", exclude: "exclude", unsure: "maybe" } as const;
