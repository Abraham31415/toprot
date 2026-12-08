"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { dispatchNotificationEmails } from "@/lib/collab/notify-email";
import { isUuid } from "@/lib/collab/roles";
import { DETAILS_MAX, TITLE_MAX, isIsoDate, isTaskStatus, taskErrorMessage } from "@/lib/collab/tasks";
import { addComment, decide, getManuscriptThreads, resolveThread, submitForReview, type Decision, type ManuscriptThread, type ReviewResult } from "@/lib/collab/review";
import type { Anchor } from "@/lib/writing/anchors";

// Every action here re-checks the project role on the server AND the database function checks it again, so the screen is only a convenience.

type Out = { error?: string; message?: string };
const done = async (studyId: string, message: string): Promise<Out> => {
  revalidatePath(`/studies/${studyId}/review`); revalidatePath("/supervisor");
  await dispatchNotificationEmails(createAdminClient(), undefined, 10).catch(() => undefined); // best effort; a daily job retries
  return { message };
};
const fail = (r: Extract<ReviewResult, { ok: false }>): Out => ({ error: r.error });

export async function submitReview(studyId: string, note: string): Promise<Out> {
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { error: a.error };
  const r = await submitForReview(createAdminClient(), a.userId, studyId, note.trim() || null);
  return r.ok ? await done(studyId, `Submitted as version ${r.number} to ${r.reviewers} supervisor${r.reviewers === 1 ? "" : "s"}. They have been notified in the app.`) : fail(r);
}

export async function reviewDecision(studyId: string, to: Decision, input: { note?: string; statement?: string; confirm?: boolean }): Promise<Out> {
  const a = await requireProject(studyId, "review");
  if (!a.ok) return { error: a.error };
  const r = await decide(createAdminClient(), a.userId, studyId, to, input);
  if (!r.ok) return fail(r);
  return await done(studyId, to === "under_review" ? "You are now reviewing the latest submission." : to === "changes_requested" ? "Changes requested. The researcher has been notified." : "Approved. This is recorded as an internal ToProt approval.");
}

export async function postComment(studyId: string, section: string, body: string, threadId: string | null, anchor: Anchor | null = null): Promise<Out> {
  const a = await requireProject(studyId, "comment");
  if (!a.ok) return { error: a.error };
  const r = await addComment(createAdminClient(), a.userId, studyId, section, body, threadId, anchor);
  if (r.ok && section.startsWith("manuscript:")) revalidatePath(`/studies/${studyId}/writing/${section.slice(11)}`);
  return r.ok ? await done(studyId, "Comment posted.") : fail(r);
}

export async function setThreadResolved(studyId: string, threadId: string, resolved: boolean): Promise<Out> {
  const a = await requireProject(studyId, "comment");
  if (!a.ok) return { error: a.error };
  const r = await resolveThread(createAdminClient(), a.userId, studyId, threadId, resolved);
  return r.ok ? await done(studyId, resolved ? "Thread resolved." : "Thread reopened.") : fail(r);
}

/** The comment threads on one manuscript, for the editor. Anyone who can read the project can read them. */
export async function listManuscriptThreads(studyId: string, manuscriptId: string): Promise<{ threads?: ManuscriptThread[]; error?: string }> {
  const a = await requireProject(studyId, "read");
  if (!a.ok) return { error: a.error };
  const r = await getManuscriptThreads(createAdminClient(), a.userId, studyId, manuscriptId);
  return r.ok ? { threads: r.threads } : { error: r.error };
}

// --- Tasks from comments ---------------------------------------------------------------------------------------------------------------
// Written with the member's own client, so row level security (review_tasks policies) and the table's guard decide what is allowed.

type TaskInput = { title: string; details?: string; assigneeId?: string | null; dueDate?: string | null; commentId?: string | null };

function cleanTask(input: TaskInput): { ok: true; row: { title: string; details: string; assignee_id: string | null; due_date: string | null } } | { ok: false; error: string } {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  if (!title || title.length > TITLE_MAX) return { ok: false, error: `Give the task a title of up to ${TITLE_MAX} characters.` };
  const details = String(input.details ?? "").trim();
  if (details.length > DETAILS_MAX) return { ok: false, error: `Details can be up to ${DETAILS_MAX.toLocaleString("en-GB")} characters.` };
  const assignee = input.assigneeId || null;
  if (assignee && !isUuid(assignee)) return { ok: false, error: "Unknown person." };
  const due = input.dueDate || null;
  if (due && !isIsoDate(due)) return { ok: false, error: "Choose a valid due date." };
  return { ok: true, row: { title, details, assignee_id: assignee, due_date: due } };
}

export async function createTask(studyId: string, input: TaskInput): Promise<Out> {
  if (!isUuid(studyId)) return { error: "Invalid project." };
  const a = await requireProject(studyId, "comment");
  if (!a.ok) return { error: a.error };
  const c = cleanTask(input);
  if (!c.ok) return { error: c.error };
  const commentId = input.commentId || null;
  if (commentId && !isUuid(commentId)) return { error: "Unknown comment." };
  const { error } = await a.supabase.from("review_tasks").insert({ study_id: studyId, comment_id: commentId, ...c.row, created_by: a.userId });
  if (error) return { error: taskErrorMessage(error.message) };
  return await done(studyId, "Task added.");
}

export async function updateTask(studyId: string, taskId: string, patch: Partial<TaskInput> & { status?: string }): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(taskId)) return { error: "Unknown task." };
  const a = await requireProject(studyId, "comment");
  if (!a.ok) return { error: a.error };
  const row: Record<string, unknown> = {};
  if (patch.status !== undefined) { if (!isTaskStatus(patch.status)) return { error: "Unknown status." }; row.status = patch.status; }
  if (patch.title !== undefined || patch.details !== undefined || patch.assigneeId !== undefined || patch.dueDate !== undefined) {
    const { data: cur } = await a.supabase.from("review_tasks").select("title, details, assignee_id, due_date").eq("id", taskId).eq("study_id", studyId).maybeSingle();
    if (!cur) return { error: "That task no longer exists." };
    const c = cleanTask({
      title: patch.title ?? (cur.title as string), details: patch.details ?? (cur.details as string),
      assigneeId: patch.assigneeId !== undefined ? patch.assigneeId : (cur.assignee_id as string | null), dueDate: patch.dueDate !== undefined ? patch.dueDate : (cur.due_date as string | null),
    });
    if (!c.ok) return { error: c.error };
    Object.assign(row, c.row);
  }
  if (!Object.keys(row).length) return { error: "Nothing to change." };
  const { data, error } = await a.supabase.from("review_tasks").update(row).eq("id", taskId).eq("study_id", studyId).select("id");
  if (error) return { error: taskErrorMessage(error.message) };
  if (!data?.length) return { error: "You do not have permission to change that task." };
  return await done(studyId, patch.status === "done" ? "Task marked done." : "Task updated.");
}

export async function deleteTask(studyId: string, taskId: string): Promise<Out> {
  if (!isUuid(studyId) || !isUuid(taskId)) return { error: "Unknown task." };
  const a = await requireProject(studyId, "comment");
  if (!a.ok) return { error: a.error };
  const { data, error } = await a.supabase.from("review_tasks").delete().eq("id", taskId).eq("study_id", studyId).select("id");
  if (error || !data?.length) return { error: "Only owners, editors and the supervisor who wrote a task can delete it." };
  return await done(studyId, "Task deleted.");
}
