// Review tasks: work items made from supervisor comments (or written directly). Stored in public.review_tasks.

export type TaskStatus = "open" | "done" | "wont_do";
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { open: "Open", done: "Done", wont_do: "Will not do" };
export const isTaskStatus = (v: unknown): v is TaskStatus => v === "open" || v === "done" || v === "wont_do";

export type ReviewTask = {
  id: string; title: string; details: string; status: TaskStatus; dueDate: string | null;
  assigneeId: string | null; assignee: string | null; createdBy: string | null; creator: string | null; createdAt: string;
  threadId: string | null; commentId: string | null; completedAt: string | null;
};

export const TITLE_MAX = 300;
export const DETAILS_MAX = 2000;

/** A task title drawn from a comment: its first sentence or line, cut at a word boundary. The person can edit it before saving. */
export function titleFromComment(body: string, max = 120): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const first = flat.split(/(?<=[.!?])\s/)[0] ?? flat;
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[,;:]$/, "")}...`;
}

/** True for a valid calendar date written YYYY-MM-DD. */
export function isIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Open tasks first (overdue, then by due date, undated last), then finished ones, newest first. */
export function sortTasks(tasks: ReviewTask[]): ReviewTask[] {
  return [...tasks].sort((a, b) => {
    if ((a.status === "open") !== (b.status === "open")) return a.status === "open" ? -1 : 1;
    if (a.status === "open") {
      if (a.dueDate !== b.dueDate) return a.dueDate == null ? 1 : b.dueDate == null ? -1 : a.dueDate.localeCompare(b.dueDate);
      return a.createdAt.localeCompare(b.createdAt);
    }
    return (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt);
  });
}

export const isOverdue = (t: Pick<ReviewTask, "status" | "dueDate">, today: string) => t.status === "open" && !!t.dueDate && t.dueDate < today;

const TASK_ERRORS: [RegExp, string][] = [
  [/task_assignee_not_editor/, "Tasks can be assigned only to an owner or editor of this project."],
  [/task_comment_not_in_project|task_thread_not_in_project/, "That comment is not part of this project."],
  [/row-level security|permission denied/, "You do not have permission to do that on this project."],
  [/check constraint/, "Check the title (1 to 300 characters) and details (up to 2,000)."],
];
export function taskErrorMessage(message: string | undefined): string {
  return TASK_ERRORS.find(([re]) => re.test(message ?? ""))?.[1] ?? "Could not save the task. Try again.";
}
