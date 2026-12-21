import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { ReportPanel } from "./report-panel";

export default async function DeviationReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title, owner_id").eq("id", studyId).single()]);
  if (!profile) redirect("/login");

  if (!study) notFound();

  const { count: registeredCount } = await supabase
    .from("protocol_versions")
    .select("id", { count: "exact", head: true })
    .eq("study_id", studyId)
    .in("status", ["registered", "superseded"]);

  const { data: uploadedFiles } = await supabase.storage
    .from("protocol-outputs")
    .list(`${studyId}/final-analysis`, { sortBy: { column: "created_at", order: "desc" } });

  const latestUpload = uploadedFiles?.[0] ?? null;

  const { data: reports } = await supabase
    .from("deviation_reports")
    .select("id, generated_at, export_docx_path")
    .eq("study_id", studyId)
    .order("generated_at", { ascending: false });

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-2xl px-6 py-10">
        <StudyNav studyId={study.id} active="deviation-report" />
        <h1 className="text-xl font-semibold text-navy">
          End-of-study deviation report
        </h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <p className="mt-2 text-xs text-navy/60">The same amendments and deviations can be placed in your dissertation or report: in Writing, use Amendments and deviations in the toolbar.</p>

        <div className="mt-6">
          <ReportPanel
            studyId={study.id}
            hasRegisteredProtocol={(registeredCount ?? 0) > 0}
            initialUploadedFileName={latestUpload?.name ?? null}
            initialUploadedPath={latestUpload ? `${study.id}/final-analysis/${latestUpload.name}` : null}
            pastReports={reports ?? []}
          />
        </div>
      </main>
    </div>
  );
}
