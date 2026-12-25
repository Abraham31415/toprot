import { MILESTONE_LABELS, type MilestoneRow } from "@/lib/protocol/milestones";
import { resolvePathway } from "@/lib/protocol/pathways";

// The dashboard's "Needs you" list (plan PR 41): what is waiting on the person across their projects, most pressing first. Built from
// rows the page has already read with the person's own access, so it shows nothing they cannot open.

export type NeedsYouItem = { key: string; kind: "comment" | "milestone" | "rec" | "form"; title: string; detail: string; href: string; tone: "urgent" | "normal" };

type Thread = { id: string; study_id: string; section: string };
type Comment = { thread_id: string; author_id: string | null; created_at: string };
type Milestone = Pick<MilestoneRow, "study_id" | "milestone_type" | "status" | "target_date">;
type Version = { study_id: string; status: string; version_number: number; rec_approved_on?: string | null };
type Form = { id: string; study_id: string; title: string };

export function needsYou(input: {
  me: string; today: string; titles: Map<string, string>;
  threads: Thread[]; comments: Comment[]; milestones: Milestone[]; versions: Version[]; forms: Form[]; responses: Map<string, number>;
  /** Projects where the REC-approval reminder is switched off. */
  noRecReminder?: Set<string>;
}): NeedsYouItem[] {
  const title = (id: string) => input.titles.get(id) ?? "A project";
  const out: NeedsYouItem[] = [];

  // Review threads whose latest comment is someone else's: an answer is waiting on the person.
  const last = new Map<string, Comment>();
  for (const c of input.comments) { const l = last.get(c.thread_id); if (!l || l.created_at < c.created_at) last.set(c.thread_id, c); }
  const waiting = new Map<string, number>();
  for (const t of input.threads) { const l = last.get(t.id); if (l && l.author_id && l.author_id !== input.me) waiting.set(t.study_id, (waiting.get(t.study_id) ?? 0) + 1); }
  for (const [study, n] of waiting) out.push({ key: `c-${study}`, kind: "comment", title: `${n} review comment${n === 1 ? "" : "s"} to answer`, detail: title(study), href: `/studies/${study}/review`, tone: "urgent" });

  for (const m of input.milestones) {
    if (m.status === "complete" || !m.target_date || m.target_date >= input.today) continue;
    out.push({ key: `m-${m.study_id}-${m.milestone_type}`, kind: "milestone", title: `${MILESTONE_LABELS[m.milestone_type]} is overdue`, detail: `${title(m.study_id)}, due ${m.target_date}`, href: `/studies/${m.study_id}/milestones`, tone: "urgent" });
  }

  // The newest locked protocol of each project that has no REC approval recorded yet: a gentle reminder, never a lock.
  const newestLocked = new Map<string, Version>();
  for (const v of input.versions) if (v.status === "registered" && (!newestLocked.has(v.study_id) || newestLocked.get(v.study_id)!.version_number < v.version_number)) newestLocked.set(v.study_id, v);
  for (const [study, v] of newestLocked) {
    if (v.rec_approved_on || input.noRecReminder?.has(study)) continue;
    out.push({ key: `r-${study}`, kind: "rec", title: "Mark REC approval when it comes", detail: `${title(study)}, protocol version ${v.version_number}`, href: `/studies/${study}/protocol`, tone: "normal" });
  }

  for (const f of input.forms) {
    const n = input.responses.get(f.id) ?? 0;
    out.push({ key: `f-${f.id}`, kind: "form", title: `${f.title} is collecting responses`, detail: `${title(f.study_id)}, ${n} so far`, href: `/studies/${f.study_id}/questionnaires`, tone: "normal" });
  }

  const order = { comment: 0, milestone: 1, rec: 2, form: 3 } as const;
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

/**
 * Whether a project's "Mark REC approval" reminder is off. It follows resolvePathway().recWarning, exactly as Research execution's REC
 * notice does (components/study-nav.tsx): off for pathways without a REC step (systematic reviews, case reports, narrative reviews),
 * off where the person switched an optional REC warning off (secondary data analysis), off for a design that matches no pathway, and
 * off for collections. A full study keeps it whatever stage_settings says, since its REC warning is always on.
 */
export function recReminderOff(study: { kind?: string | null; pathway?: string | null; stage_settings?: unknown }, studyDesign: string | null | undefined): boolean {
  if (study.kind === "collection") return true;
  return !resolvePathway({ studyDesign: studyDesign ?? null, pathway: study.pathway, stageSettings: study.stage_settings }).recWarning;
}
