"use client";

import { useId, useState } from "react";
import { Button, StatusIndicator } from "@/components/ds";
import { isOverdue, TASK_STATUS_LABEL, TITLE_MAX, DETAILS_MAX, type ReviewTask, type TaskStatus } from "@/lib/collab/tasks";
import { createTask, deleteTask, updateTask } from "./actions";
import { Hint } from "@/components/ds/hint";

type Run = (fn: () => Promise<{ error?: string; message?: string }>, after?: () => void) => void;
export type Assignee = { id: string; name: string };
const box = "w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-primary";
const today = () => new Date().toISOString().slice(0, 10);

/** The form that turns a comment into a task (or adds a task with no comment). */
export function TaskForm({ studyId, assignees, run, pending, commentId = null, initialTitle = "", onDone }: {
  studyId: string; assignees: Assignee[]; run: Run; pending: boolean; commentId?: string | null; initialTitle?: string; onDone?: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [details, setDetails] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const id = useId();
  return (
    <form className="mt-2 grid gap-2 rounded-card border border-line bg-paper p-3 sm:grid-cols-2"
      onSubmit={(e) => { e.preventDefault(); run(() => createTask(studyId, { title, details, assigneeId: assignee || null, dueDate: due || null, commentId }), () => { setTitle(""); setDetails(""); setAssignee(""); setDue(""); onDone?.(); }); }}>
      <label htmlFor={`${id}-t`} className="text-sm font-medium sm:col-span-2">Task<input id={`${id}-t`} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} className={`${box} mt-1`} required /></label>
      <label htmlFor={`${id}-d`} className="text-sm font-medium sm:col-span-2">Details <span className="font-normal text-ink-soft">(optional)</span><textarea id={`${id}-d`} rows={2} value={details} maxLength={DETAILS_MAX} onChange={(e) => setDetails(e.target.value)} className={`${box} mt-1`} /></label>
      <label htmlFor={`${id}-a`} className="text-sm font-medium">Assign to<select id={`${id}-a`} value={assignee} onChange={(e) => setAssignee(e.target.value)} className={`${box} mt-1`}><option value="">Nobody yet</option>{assignees.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label htmlFor={`${id}-due`} className="text-sm font-medium">Due <span className="font-normal text-ink-soft">(optional)</span><input id={`${id}-due`} type="date" value={due} onChange={(e) => setDue(e.target.value)} className={`${box} mt-1`} /></label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" loading={pending} disabled={!title.trim()}>Add task</Button>
        {onDone && <Button type="button" size="sm" variant="secondary" onClick={onDone}>Cancel</Button>}
      </div>
    </form>
  );
}

export function TaskList({ studyId, userId, role, tasks, assignees, run, pending, commentText }: {
  studyId: string; userId: string; role: string; tasks: ReviewTask[]; assignees: Assignee[]; run: Run; pending: boolean; commentText: Map<string, string>;
}) {
  const canEdit = role !== "viewer";
  const canDeleteAny = role === "owner" || role === "editor";
  const [adding, setAdding] = useState(false);
  const [show, setShow] = useState<"open" | "all">("open");
  const shown = tasks.filter((t) => show === "all" || t.status === "open");
  const open = tasks.filter((t) => t.status === "open").length;
  const now = today();

  return (
    <section aria-labelledby="tasks-h">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="tasks-h" className="type-eyebrow">Tasks ({open} open)</h2>
        <div role="group" aria-label="Filter tasks" className="flex gap-1 text-sm">
          {(["open", "all"] as const).map((f) => <button key={f} type="button" aria-pressed={show === f} onClick={() => setShow(f)} className={`rounded-control px-2 py-1 ${show === f ? "bg-primary text-white" : "text-ink-soft hover:text-ink"}`}>{f === "open" ? "Open" : "All"}</button>)}
        </div>
      </div>
      <Hint label="About tasks" className="mb-3">Turn a comment into a task with &quot;Make a task&quot; below it, or add one here. Tasks can be assigned to an owner or editor, who is notified in the app.</Hint>
      {canEdit && (adding ? <TaskForm studyId={studyId} assignees={assignees} run={run} pending={pending} onDone={() => setAdding(false)} />
        : <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>Add a task</Button>)}
      {shown.length === 0 ? <p className="mt-3 text-sm text-ink-soft">{show === "open" ? "No open tasks." : "No tasks yet."}</p> : (
        <ul className="mt-3 flex flex-col gap-2">
          {shown.map((t) => {
            const late = isOverdue(t, now);
            const source = t.commentId ? commentText.get(t.commentId) : undefined;
            return (
              <li key={t.id} className={`rounded-card border bg-surface p-3 ${t.status === "open" ? "border-line-strong" : "border-line opacity-80"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-sm font-medium text-ink ${t.status !== "open" ? "line-through" : ""}`}>{t.title}</p>
                    <p className="text-xs text-ink-soft">
                      {t.assignee ? `Assigned to ${t.assignee}` : "Not assigned"}{t.dueDate ? ` · due ${new Date(`${t.dueDate}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC" })}` : ""}{late ? " · overdue" : ""}{t.creator ? ` · added by ${t.creator}` : ""}
                    </p>
                    {t.details && <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{t.details}</p>}
                    {source && <p className="mt-1 border-l-2 border-line pl-2 text-xs text-ink-soft">From the comment: {source.length > 200 ? `${source.slice(0, 200)}...` : source}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusIndicator compact status={t.status === "done" ? "success" : late ? "warning" : t.status === "open" ? "info" : "neutral"}>{TASK_STATUS_LABEL[t.status]}</StatusIndicator>
                    {canEdit && (
                      <>
                        <label className="sr-only" htmlFor={`st-${t.id}`}>Status</label>
                        <select id={`st-${t.id}`} value={t.status} disabled={pending} onChange={(e) => run(() => updateTask(studyId, t.id, { status: e.target.value as TaskStatus }))} className="rounded-control border border-line-strong bg-surface px-2 py-1 text-xs">
                          {(Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((s) => <option key={s} value={s}>{TASK_STATUS_LABEL[s]}</option>)}
                        </select>
                        <label className="sr-only" htmlFor={`as-${t.id}`}>Assignee</label>
                        <select id={`as-${t.id}`} value={t.assigneeId ?? ""} disabled={pending} onChange={(e) => run(() => updateTask(studyId, t.id, { assigneeId: e.target.value || null }))} className="rounded-control border border-line-strong bg-surface px-2 py-1 text-xs">
                          <option value="">Nobody</option>
                          {assignees.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        {(canDeleteAny || t.createdBy === userId) && <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => deleteTask(studyId, t.id))}>Delete</Button>}
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
