// Dual screening: two reviewers decide each record on their own, and the record's final decision follows from their votes. Pure, for
// tests. The server actions (app/studies/[id]/screening/dual-actions.ts) store the votes and the final decision; nothing here talks to
// the database.
//
// Rules:
// - A record needs REQUIRED_VOTES votes at a stage before it can be settled.
// - When the votes are all the same and none is "maybe", the reviewers agree and that is the final decision. Two full-text exclusions
//   agree even when their reasons differ; the earliest reason is kept, and whoever resolves can change it.
// - Otherwise (different votes, or a "maybe") the record is a disagreement that someone resolves by hand.
// - A final decision set by hand (resolved) is not changed by later votes.

export type Stage = "title_abstract" | "full_text";
export type Vote = { reviewerId: string; decision: string; reason: string; updatedAt: string };
export type Consensus =
  | { state: "waiting"; votes: number }
  | { state: "agreed"; decision: string; reason: string }
  | { state: "conflict" };

export const REQUIRED_VOTES = 2;

export const STAGE_DECISIONS: Record<Stage, readonly string[]> = {
  title_abstract: ["include", "exclude", "maybe"],
  full_text: ["include", "exclude", "not_retrieved"],
};

export function consensus(votes: readonly Vote[]): Consensus {
  if (votes.length < REQUIRED_VOTES) return { state: "waiting", votes: votes.length };
  const first = votes[0].decision;
  if (first === "maybe" || votes.some((v) => v.decision !== first)) return { state: "conflict" };
  const earliest = [...votes].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))[0];
  return { state: "agreed", decision: first, reason: first === "exclude" ? earliest.reason : "" };
}

/**
 * The final decision at a stage after a vote. Null means no final decision yet. A resolved stage keeps its decision; otherwise the
 * final decision is the reviewers' agreed one, or none.
 */
export function finalAfterVotes(votes: readonly Vote[], current: { decision: string | null; reason: string; resolved: boolean }): { decision: string | null; reason: string } {
  if (current.resolved) return { decision: current.decision, reason: current.reason };
  const c = consensus(votes);
  return c.state === "agreed" ? { decision: c.decision, reason: c.reason } : { decision: null, reason: "" };
}

// ---- Agreement between reviewers ----

export type PairAgreement = {
  a: string; b: string;
  /** Records both reviewers decided at this stage. */
  n: number;
  /** Records on which they gave the same decision. */
  same: number;
  /** Proportion of records with the same decision, 0 to 1. */
  agreement: number;
  /** Cohen's kappa, or null when it is not defined (fewer than two records, or both reviewers used one category only). */
  kappa: number | null;
};

/**
 * Cohen's kappa for two raters over the same items: (po - pe) / (1 - pe), with pe from each rater's own category proportions
 * (Cohen J. Educ Psychol Meas 1960;20:37-46). Null when pe is 1 (every decision in one category) or there are fewer than two items.
 */
export function cohenKappa(pairs: readonly [string, string][]): number | null {
  const n = pairs.length;
  if (n < 2) return null;
  const cats = new Set<string>();
  const ca = new Map<string, number>(), cb = new Map<string, number>();
  let same = 0;
  for (const [x, y] of pairs) {
    cats.add(x); cats.add(y);
    ca.set(x, (ca.get(x) ?? 0) + 1);
    cb.set(y, (cb.get(y) ?? 0) + 1);
    if (x === y) same++;
  }
  const po = same / n;
  let pe = 0;
  for (const c of cats) pe += ((ca.get(c) ?? 0) / n) * ((cb.get(c) ?? 0) / n);
  if (pe >= 1 - 1e-12) return null;
  return (po - pe) / (1 - pe);
}

/** Agreement for every pair of reviewers who decided at least one record in common at a stage, the pair with most records first. */
export function pairAgreements(votes: readonly { referenceId: string; reviewerId: string; decision: string }[]): PairAgreement[] {
  const byReviewer = new Map<string, Map<string, string>>();
  for (const v of votes) {
    if (!byReviewer.has(v.reviewerId)) byReviewer.set(v.reviewerId, new Map());
    byReviewer.get(v.reviewerId)!.set(v.referenceId, v.decision);
  }
  const ids = [...byReviewer.keys()].sort();
  const out: PairAgreement[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const A = byReviewer.get(ids[i])!, B = byReviewer.get(ids[j])!;
      const pairs: [string, string][] = [];
      for (const [ref, d] of A) { const e = B.get(ref); if (e !== undefined) pairs.push([d, e]); }
      if (!pairs.length) continue;
      const same = pairs.filter(([x, y]) => x === y).length;
      out.push({ a: ids[i], b: ids[j], n: pairs.length, same, agreement: same / pairs.length, kappa: cohenKappa(pairs) });
    }
  }
  return out.sort((x, y) => y.n - x.n);
}

/** Landis and Koch's (Biometrics 1977;33:159-74) words for a kappa value, as reviews usually report them. */
export function kappaWords(k: number | null): string {
  if (k === null) return "not defined";
  if (k < 0) return "poor";
  if (k <= 0.2) return "slight";
  if (k <= 0.4) return "fair";
  if (k <= 0.6) return "moderate";
  if (k <= 0.8) return "substantial";
  return "almost perfect";
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const k2 = (k: number) => k.toFixed(2);

/**
 * A methods sentence on screening from the agreement actually found. Only numbers from the votes are used; where a stage has no pair
 * of reviewers yet, it is left out.
 */
export function methodsSentence(ta: PairAgreement | null, ft: PairAgreement | null): string {
  const part = (p: PairAgreement) => `agreement ${pct(p.agreement)} on ${p.n} record${p.n === 1 ? "" : "s"}${p.kappa === null ? "" : `, Cohen's kappa ${k2(p.kappa)}`}`;
  const bits = [ta ? `titles and abstracts (${part(ta)})` : "", ft ? `full texts (${part(ft)})` : ""].filter(Boolean);
  if (!bits.length) return "Two reviewers independently screened titles and abstracts, then full texts. Disagreements were resolved by discussion or by a third reviewer.";
  return `Two reviewers independently screened ${bits.join(", then ")}. Disagreements were resolved by discussion or by a third reviewer.`;
}
