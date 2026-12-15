import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { MILESTONE_TYPES, type MilestoneRow as MilestoneRowType } from "@/lib/protocol/milestones";
import { MilestoneRow } from "./milestone-row";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";

export default async function MilestonesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single()]);
  if (!profile) redirect("/login");

  if (!study) notFound();

  const { data: milestones } = await supabase
    .from("milestones")
    .select("*")
    .eq("study_id", studyId);

  const byType = new Map((milestones ?? []).map((m) => [m.milestone_type, m as MilestoneRowType]));
  const isOwner = can(await roleOf(supabase, study.id), "write"); // may edit: owner or editor

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-3xl px-6 py-10">
        <StudyNav studyId={study.id} active="milestones" />
        <h1 className="text-xl font-semibold text-navy">Milestone tracker</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>

        <div className="mt-6 flex flex-col gap-2">
          {MILESTONE_TYPES.map((type) => {
            const milestone = byType.get(type);
            if (!milestone) return null;
            return (
              <MilestoneRow key={type} studyId={study.id} milestone={milestone} readOnly={!isOwner} />
            );
          })}
        </div>
      </main>
    </div>
  );
}
