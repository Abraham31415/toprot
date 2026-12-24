"use server";

import { revalidatePath } from "next/cache";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { consensus, finalAfterVotes, STAGE_DECISIONS, type Consensus, type Stage, type Vote } from "@/lib/review/dual";
import type { Decision } from "./actions";

// Dual screening (20270301090000_dual_screening.sql). Each reviewer's vote is their own row; the record's final decision in
// reference_screening follows from the votes (lib/review/dual.ts) unless someone resolved it by hand. Row level security lets owners
// and editors vote as themselves only; these actions check the role first so the message is clear.

export type ShownVote = { reviewerId: string; decision: string; reason: string };
export type VoteResult = { ok: true; final: Decision; votes: ShownVote[]; state: Consensus["state"] | "resolved"; mine: string | null } | { ok: false; error: string };

const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const isStage = (s: unknown): s is Stage => s === "title_abstract" || s === "full_text";
type FinalRow = { title_abstract: string | null; full_text: string | null; exclusion_reason: string; ta_resolved: boolean; ft_resolved: boolean };
const EMPTY: FinalRow = { title_abstract: null, full_text: null, exclusion_reason: "", ta_resolved: false, ft_resolved: false };

type Db = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"];

async function load(db: Db, studyId: string, referenceId: string, stage: Stage): Promise<{ votes: Vote[]; row: FinalRow } | null> {
  const [v, f] = await Promise.all([
    db.from("reference_screening_votes").select("reviewer_id, decision, reason, updated_at").eq("study_id", studyId).eq("reference_id", referenceId).eq("stage", stage).order("updated_at"),
    db.from("reference_screening").select("title_abstract, full_text, exclusion_reason, ta_resolved, ft_resolved").eq("study_id", studyId).eq("reference_id", referenceId).maybeSingle(),
  ]);
  if (v.error || f.error) return null;
  return {
    votes: (v.data ?? []).map((x) => ({ reviewerId: x.reviewer_id as string, decision: x.decision as string, reason: (x.reason as string) ?? "", updatedAt: x.updated_at as string })),
    row: (f.data as FinalRow | null) ?? EMPTY,
  };
}

/** Writes the final decision for the record, deleting the row when nothing is left in it. */
async function writeFinal(db: Db, studyId: string, referenceId: string, userId: string, row: FinalRow): Promise<boolean> {
  // A record reaches full text only after an inclusion at title and abstract.
  if (row.title_abstract !== "include") row = { ...row, full_text: null, ft_resolved: false };
  if (row.full_text !== "exclude") row = { ...row, exclusion_reason: "" };
  const empty = row.title_abstract === null && row.full_text === null && !row.ta_resolved && !row.ft_resolved;
  const { error } = empty
    ? await db.from("reference_screening").delete().eq("study_id", studyId).eq("reference_id", referenceId)
    : await db.from("reference_screening").upsert(
        { study_id: studyId, reference_id: referenceId, ...row, updated_by: userId, updated_at: new Date().toISOString() },
        { onConflict: "study_id,reference_id" },
      );
  return !error;
}

const toDecision = (r: FinalRow): Decision => ({ titleAbstract: r.title_abstract as Decision["titleAbstract"], fullText: r.full_text as Decision["fullText"], reason: r.exclusion_reason ?? "" });

async function dualOn(db: Db, studyId: string): Promise<boolean> {
  const { data } = await db.from("study_review_settings").select("dual_screening").eq("study_id", studyId).maybeSingle();
  return !!data?.dual_screening;
}

function result(votes: Vote[], row: FinalRow, stage: Stage, userId: string): VoteResult {
  const resolved = stage === "title_abstract" ? row.ta_resolved : row.ft_resolved;
  const mine = votes.find((v) => v.reviewerId === userId)?.decision ?? null;
  // Others' votes are shown once you have voted, or once the record has its two votes.
  const shown = mine !== null || votes.length >= 2 ? votes.map((v) => ({ reviewerId: v.reviewerId, decision: v.decision, reason: v.reason })) : [];
  return { ok: true, final: toDecision(row), votes: shown, state: resolved ? "resolved" : consensus(votes).state, mine };
}

/** Records, changes (decision) or removes (null) the signed-in reviewer's own vote, then updates the record's final decision. */
export async function castVote(studyId: string, referenceId: string, stage: Stage, decision: string | null, reason = ""): Promise<VoteResult> {
  if (!isUuid(studyId) || !isUuid(referenceId) || !isStage(stage)) return { ok: false, error: "Invalid request." };
  if (decision !== null && !STAGE_DECISIONS[stage].includes(decision)) return { ok: false, error: "Unknown decision." };
  const why = stage === "full_text" && decision === "exclude" ? oneLine(reason, 300) : "";
  if (stage === "full_text" && decision === "exclude" && !why) return { ok: false, error: "Give the reason for excluding this report at full text." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!(await dualOn(a.supabase, studyId))) return { ok: false, error: "Dual screening is switched off for this review." };
  const before = await load(a.supabase, studyId, referenceId, stage);
  if (!before) return { ok: false, error: "Could not read this record. Try again." };
  if (stage === "full_text" && before.row.title_abstract !== "include") return { ok: false, error: "This record is not included at title and abstract yet." };

  const { error } = decision === null
    ? await a.supabase.from("reference_screening_votes").delete().eq("study_id", studyId).eq("reference_id", referenceId).eq("stage", stage).eq("reviewer_id", a.userId)
    : await a.supabase.from("reference_screening_votes").upsert(
        { study_id: studyId, reference_id: referenceId, reviewer_id: a.userId, stage, decision, reason: why, updated_at: new Date().toISOString() },
        { onConflict: "study_id,reference_id,reviewer_id,stage" },
      );
  if (error) return { ok: false, error: "Could not save your decision. Try again." };

  const after = await load(a.supabase, studyId, referenceId, stage);
  if (!after) return { ok: false, error: "Your decision was saved, but the record could not be read again. Reload the page." };
  const row = after.row;
  const resolved = stage === "title_abstract" ? row.ta_resolved : row.ft_resolved;
  const current = stage === "title_abstract" ? row.title_abstract : row.full_text;
  const next = finalAfterVotes(after.votes, { decision: current, reason: row.exclusion_reason, resolved });
  let written = row;
  if (next.decision !== current || (stage === "full_text" && next.reason !== row.exclusion_reason)) {
    written = stage === "title_abstract" ? { ...row, title_abstract: next.decision } : { ...row, full_text: next.decision, exclusion_reason: next.reason };
    if (!(await writeFinal(a.supabase, studyId, referenceId, a.userId, written))) return { ok: false, error: "Your decision was saved, but the record's final decision could not be updated. Reload the page." };
    if (written.title_abstract !== "include") written = { ...written, full_text: null, ft_resolved: false, exclusion_reason: "" };
  }
  return result(after.votes, written, stage, a.userId);
}

/**
 * Sets a record's final decision at a stage by hand, to resolve a disagreement (decision), or hands it back to the reviewers' votes
 * (null). A resolved decision is not changed by later votes.
 */
export async function resolveScreening(studyId: string, referenceId: string, stage: Stage, decision: string | null, reason = ""): Promise<VoteResult> {
  if (!isUuid(studyId) || !isUuid(referenceId) || !isStage(stage)) return { ok: false, error: "Invalid request." };
  if (decision !== null && !STAGE_DECISIONS[stage].includes(decision)) return { ok: false, error: "Unknown decision." };
  if (stage === "title_abstract" && decision === "maybe") return { ok: false, error: "Resolve with include or exclude." };
  const why = stage === "full_text" && decision === "exclude" ? oneLine(reason, 300) : "";
  if (stage === "full_text" && decision === "exclude" && !why) return { ok: false, error: "Give the reason for excluding this report at full text." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const cur = await load(a.supabase, studyId, referenceId, stage);
  if (!cur) return { ok: false, error: "Could not read this record. Try again." };
  if (stage === "full_text" && cur.row.title_abstract !== "include") return { ok: false, error: "This record is not included at title and abstract yet." };
  let row: FinalRow;
  if (decision === null) {
    const back = finalAfterVotes(cur.votes, { decision: null, reason: "", resolved: false });
    row = stage === "title_abstract" ? { ...cur.row, title_abstract: back.decision, ta_resolved: false } : { ...cur.row, full_text: back.decision, exclusion_reason: back.reason, ft_resolved: false };
  } else {
    row = stage === "title_abstract" ? { ...cur.row, title_abstract: decision, ta_resolved: true } : { ...cur.row, full_text: decision, exclusion_reason: why, ft_resolved: true };
  }
  if (!(await writeFinal(a.supabase, studyId, referenceId, a.userId, row))) return { ok: false, error: "Could not save the final decision. Try again." };
  if (row.title_abstract !== "include") row = { ...row, full_text: null, ft_resolved: false, exclusion_reason: "" };
  return result(cur.votes, row, stage, a.userId);
}

/**
 * Switches dual screening on or off. Switching on keeps every final decision made so far, marked as resolved, so the first new vote
 * on such a record does not undo it.
 */
export async function setDualScreening(studyId: string, on: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(studyId) || typeof on !== "boolean") return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  const now = new Date().toISOString();
  const { error } = await a.supabase.from("study_review_settings").upsert({ study_id: studyId, dual_screening: on, updated_by: a.userId, updated_at: now }, { onConflict: "study_id" });
  if (error) return { ok: false, error: error.message.includes("dual_screening") ? "Dual screening is not available yet. The database update that adds it has not been applied." : "Could not save. Try again." };
  if (on) {
    const [ta, ft] = await Promise.all([
      a.supabase.from("reference_screening").update({ ta_resolved: true, updated_by: a.userId, updated_at: now }).eq("study_id", studyId).not("title_abstract", "is", null).eq("ta_resolved", false),
      a.supabase.from("reference_screening").update({ ft_resolved: true, updated_by: a.userId, updated_at: now }).eq("study_id", studyId).not("full_text", "is", null).eq("ft_resolved", false),
    ]);
    if (ta.error || ft.error) return { ok: false, error: "Dual screening is on, but earlier decisions could not be kept as final. Try switching it on again." };
  }
  revalidatePath(`/studies/${studyId}/screening`);
  return { ok: true };
}
