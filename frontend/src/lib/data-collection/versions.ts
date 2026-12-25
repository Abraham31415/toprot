import type { Question } from "@/lib/builders/questionnaire";
import type { ResponseRow } from "./to-dataset";

// Responses entered on an older version of a form's questionnaire, lined up with the version the form uses now. Answers are stored by
// variable name, and a variable name carries the question's number and first words, so fixing a question's wording, or adding a
// question above it, renames its column. The question's id stays the same, so an older answer is moved to the current column of the
// question with the same id, as long as the answer still means the same thing: same type, same answer options (codes and labels),
// same unit. When the type or the options changed, the older answers stay in their own "earlier version" column. Pure, for tests.

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const words = (s: string) => new Set(norm(s).replace(/[^\p{L}\p{N} ]/gu, " ").split(" ").filter(Boolean));

/** Ids made from a row's position (questionnaire.ts normalizeRows): an import or a regenerated questionnaire can give them to other questions. */
const POSITIONAL_ID = /^r\d+$/;

/** Whether two wordings share at least half their words: a wording fix, not another question. */
function similarText(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return norm(a) === norm(b);
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.max(x.size, y.size) >= 0.5;
}

/** Whether an answer given to `older` means the same for `current`: same type, the same answer codes with the same labels, same unit. */
export function sameAnswers(older: Question, current: Question): boolean {
  if (older.type !== current.type || norm(older.unit) !== norm(current.unit)) return false;
  if (older.choices.length !== current.choices.length) return false;
  const labels = new Map(current.choices.map(([c, l]) => [c, norm(l)]));
  return older.choices.every(([c, l]) => labels.get(c) === norm(l));
}

/** The stored keys of a question, by part: "" for the answer, "_<code>" for each option of a multi question, "_other" for Other. */
function keysOf(q: Question): Map<string, string> {
  const out = new Map<string, string>();
  if (q.type === "note" || q.type === "gps") return out;
  if (q.type === "multi") for (const [code] of q.choices) out.set(`_${code}`, `${q.variable}_${code}`);
  else out.set("", q.variable);
  if (q.other) out.set("_other", `${q.variable}_other`);
  return out;
}

/**
 * Each stored key of the older version: the current version's key it now belongs to, or null when its question is not carried over
 * (removed, or its type or options changed). Keys of no older question are not in the map.
 */
export function versionKeyMap(older: Question[], current: Question[]): Map<string, string | null> {
  const byId = new Map(current.map((q) => [q.id, q]));
  const out = new Map<string, string | null>();
  for (const o of older) {
    const c = byId.get(o.id);
    const carried = !!c && sameAnswers(o, c) && (!POSITIONAL_ID.test(o.id) || similarText(o.text, c.text));
    const to = c && carried ? keysOf(c) : null;
    for (const [part, key] of keysOf(o)) out.set(key, to?.get(part) ?? null);
  }
  return out;
}

export type VersionQuestions = { questions: Question[]; number: number };

/**
 * The responses with their answers under the current version's keys (see versionKeyMap). Responses entered on the current version, or
 * on a version that cannot be read, are left as they are. An older answer that is not carried over keeps its own key, unless the current
 * version uses that key for another question: then it becomes "<key>_v<version>" so it never lands in the other question's column.
 */
export function alignResponses(current: Question[], currentVersionId: string | null, versions: Map<string, VersionQuestions>, rows: ResponseRow[]): ResponseRow[] {
  const currentKeys = new Set(current.flatMap((q) => [...keysOf(q).values()]));
  const maps = new Map<string, Map<string, string | null>>();
  return rows.map((r) => {
    const vid = r.questionnaire_version_id ?? null;
    const older = vid && vid !== currentVersionId ? versions.get(vid) : undefined;
    if (!older || !r.answers) return r;
    let map = maps.get(vid!);
    if (!map) { map = versionKeyMap(older.questions, current); maps.set(vid!, map); }
    const out: Record<string, unknown> = {};
    const rest: [string, unknown][] = [];
    for (const [k, v] of Object.entries(r.answers)) {
      const to = map.get(k);
      if (to) out[to] = v;
      else if (to === null && currentKeys.has(k)) {
        let name = `${k}_v${older.number}`;
        while (currentKeys.has(name)) name += "_old";
        rest.push([name, v]);
      } else rest.push([k, v]);
    }
    for (const [k, v] of rest) if (!(k in out)) out[k] = v;
    return { ...r, answers: out };
  });
}

/** Every older key whose answers now live under another current key (old key to current key), across the given versions. */
export function movedKeys(current: Question[], versions: Iterable<VersionQuestions>): Map<string, string> {
  const out = new Map<string, string>();
  for (const v of versions) for (const [from, to] of versionKeyMap(v.questions, current)) if (to && to !== from && !out.has(from)) out.set(from, to);
  return out;
}

/**
 * Links from protocol variables to this dataset's columns that pointed at a column now merged into the current version's column: each
 * moved to that column. Only links whose column is no longer in the dataset, and whose new column is, are moved.
 */
export function linksToMove(links: { slug: string; column: string }[], moved: Map<string, string>, columns: Set<string>): { slug: string; column: string }[] {
  const out: { slug: string; column: string }[] = [];
  for (const l of links) {
    const to = moved.get(l.column);
    if (to && !columns.has(l.column) && columns.has(to)) out.push({ slug: l.slug, column: to });
  }
  return out;
}
