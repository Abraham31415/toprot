import { describe, expect, it } from "vitest";
import { isIsoDate, isOverdue, sortTasks, taskErrorMessage, titleFromComment, type ReviewTask } from "../tasks";

describe("a task title from a comment", () => {
  it("uses the first sentence", () => {
    expect(titleFromComment("Justify the sample size.  Also check the references.")).toBe("Justify the sample size.");
  });
  it("cuts a long sentence at a word boundary", () => {
    const t = titleFromComment("Please rewrite the eligibility criteria so that the age limits, the diagnostic criteria and the exclusions are all stated", 60);
    expect(t.endsWith("...")).toBe(true);
    expect(t.length).toBeLessThanOrEqual(63);
    expect(t).toBe("Please rewrite the eligibility criteria so that the age...");
  });
});

describe("due dates", () => {
  it("accepts only real calendar dates", () => {
    expect(isIsoDate("2026-12-31")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("31/12/2026")).toBe(false);
  });
  it("calls an open task past its date overdue, never a finished one", () => {
    expect(isOverdue({ status: "open", dueDate: "2026-11-30" }, "2026-12-01")).toBe(true);
    expect(isOverdue({ status: "open", dueDate: "2026-12-01" }, "2026-12-01")).toBe(false);
    expect(isOverdue({ status: "done", dueDate: "2026-11-30" }, "2026-12-01")).toBe(false);
    expect(isOverdue({ status: "open", dueDate: null }, "2026-12-01")).toBe(false);
  });
});

describe("ordering tasks", () => {
  const t = (id: string, status: ReviewTask["status"], dueDate: string | null, createdAt: string, completedAt: string | null = null): ReviewTask =>
    ({ id, title: id, details: "", status, dueDate, assigneeId: null, assignee: null, createdBy: null, creator: null, createdAt, threadId: null, commentId: null, completedAt });
  it("puts open tasks first by due date, undated last, then finished ones newest first", () => {
    const out = sortTasks([
      t("done-old", "done", null, "2026-01-01", "2026-02-01"), t("undated", "open", null, "2026-01-01"), t("late", "open", "2026-01-05", "2026-01-02"),
      t("soon", "open", "2026-03-01", "2026-01-01"), t("done-new", "wont_do", null, "2026-01-01", "2026-03-01"),
    ]);
    expect(out.map((x) => x.id)).toEqual(["late", "soon", "undated", "done-new", "done-old"]);
  });
});

describe("error messages", () => {
  it("explains database refusals in plain words", () => {
    expect(taskErrorMessage('new row violates row-level security policy for table "review_tasks"')).toMatch(/permission/);
    expect(taskErrorMessage("task_assignee_not_editor")).toMatch(/owner or editor/);
    expect(taskErrorMessage("something odd")).toBe("Could not save the task. Try again.");
  });
});
