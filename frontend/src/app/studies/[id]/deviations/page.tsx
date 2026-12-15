import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { DeviationForm } from "./deviation-form";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";

export default async function DeviationsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single()]);
  if (!profile) redirect("/login");

  if (!study) notFound();

  const { data: version } = await supabase
    .from("protocol_versions")
    .select("id")
    .eq("study_id", studyId)
    .in("status", ["draft", "registered"])
    .order("version_number", { ascending: false })
    .limit(1)
    .single();

  if (!version) notFound();

  const { data: deviations } = await supabase
    .from("deviations")
    .select("id, category, description, occurred_at, impact_assessment, created_at")
    .eq("study_id", studyId)
    .order("occurred_at", { ascending: false });

  const isOwner = can(await roleOf(supabase, study.id), "write"); // may edit: owner or editor

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-2xl px-6 py-10">
        <StudyNav studyId={study.id} active="deviations" />
        <h1 className="text-xl font-semibold text-navy">Deviation log</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>

        {isOwner && (
          <div className="mt-6">
            <DeviationForm studyId={study.id} versionId={version.id} />
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {!deviations?.length && (
            <p className="text-sm text-navy/65">No deviations logged.</p>
          )}
          {deviations?.map((d) => (
            <div
              key={d.id}
              className="rounded-lg border border-line bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium capitalize text-navy">
                  {d.category.replace("_", " ")}
                </span>
                <span className="text-sm text-navy/65">
                  {new Date(d.occurred_at).toLocaleDateString()}
                </span>
              </div>
              <p className="mt-1 text-sm text-navy/85">{d.description}</p>
              {d.impact_assessment && (
                <p className="mt-1 text-sm text-navy/65">
                  Impact: {d.impact_assessment}
                </p>
              )}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
