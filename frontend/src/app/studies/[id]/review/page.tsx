import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { StudyNav } from "@/components/study-nav";
import { getOverview, REVIEW_DISCLAIMER } from "@/lib/collab/review";
import { isTaskStatus, sortTasks, type ReviewTask } from "@/lib/collab/tasks";
import { ReviewPanel } from "./review-panel";

export const metadata: Metadata = { title: "Supervisor review", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: study } = await supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single();
  if (!study) notFound();
  const r = await getOverview(createAdminClient(), user.id, studyId);
  if (!r.ok) notFound();

  // Tasks and the people they can be assigned to (owners and editors), read with the viewer's own session.
  const [{ data: taskRows }, { data: editors }] = await Promise.all([
    supabase.from("review_tasks").select("id, title, details, status, due_date, assignee_id, created_by, created_at, thread_id, comment_id, completed_at").eq("study_id", studyId).order("created_at", { ascending: false }).limit(500),
    supabase.from("project_memberships").select("user_id").eq("study_id", studyId).eq("role", "editor"),
  ]);
  const assignable = [study.owner_id as string, ...(editors ?? []).map((e) => e.user_id as string)];
  const ids = [...new Set([...assignable, ...(taskRows ?? []).flatMap((t) => [t.assignee_id, t.created_by]).filter((x): x is string => !!x)])];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? "Member"]));
  const tasks: ReviewTask[] = sortTasks((taskRows ?? []).filter((t) => isTaskStatus(t.status)).map((t) => ({
    id: t.id as string, title: t.title as string, details: (t.details as string) ?? "", status: t.status as ReviewTask["status"], dueDate: (t.due_date as string | null) ?? null,
    assigneeId: (t.assignee_id as string | null) ?? null, assignee: t.assignee_id ? nameOf.get(t.assignee_id as string) ?? "Former member" : null,
    createdBy: (t.created_by as string | null) ?? null, creator: t.created_by ? nameOf.get(t.created_by as string) ?? "Former member" : null, createdAt: t.created_at as string,
    threadId: (t.thread_id as string | null) ?? null, commentId: (t.comment_id as string | null) ?? null, completedAt: (t.completed_at as string | null) ?? null,
  })));
  const assignees = assignable.map((id) => ({ id, name: nameOf.get(id) ?? "Member" }));

  return (
    <div className="min-h-screen bg-paper">
      <div className="mx-auto max-w-6xl px-6 pt-10 pb-16">
        <StudyNav studyId={study.id} active="review" />
        <h1 className="text-xl font-semibold text-navy">Supervisor review</h1>
        <p className="mt-1 max-w-3xl text-sm text-navy/70">{REVIEW_DISCLAIMER}</p>
        <ReviewPanel studyId={study.id} userId={user.id} overview={r.overview} tasks={tasks} assignees={assignees} />
      </div>
    </div>
  );
}
