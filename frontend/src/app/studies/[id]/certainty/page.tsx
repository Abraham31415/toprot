import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { analysisFacts, type AnalysisFacts } from "@/lib/review/grade";
import { gradeData } from "@/lib/review/report-data";
import { formState } from "@/lib/review/extraction-server";
import { newestOfEach } from "@/lib/datastudio/planned";
import { CertaintyWorkspace } from "./workspace";

export const metadata = { title: "Certainty of evidence" };

export default async function CertaintyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [grade, role, analyses, form] = await Promise.all([
    gradeData(supabase, studyId),
    roleOf(supabase, studyId),
    supabase.from("ds_analyses").select("id, title, config, result, dataset_id, method, created_at").eq("study_id", studyId).eq("method", "meta_analysis").eq("status", "completed").order("created_at", { ascending: false }).limit(200),
    formState(supabase, studyId),
  ]);
  // Re-runs of one analysis on newer data are listed once, as the newest run.
  const saved: (AnalysisFacts & { id: string })[] = newestOfEach((analyses.data ?? []) as { id: string; title: string; config: unknown; result: unknown; dataset_id: string; method: string; created_at: string }[])
    .map((r) => ({ id: r.id, ...analysisFacts(r) }));

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        <StudyNav studyId={study.id} active="certainty" />
        <h1 className="text-xl font-semibold text-navy">Certainty of evidence</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        {!grade ? (
          <p role="alert" className="mt-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Certainty of evidence is not available yet. The database update that adds it (20270320090000_review_grade.sql) has not been applied.
          </p>
        ) : (
          <CertaintyWorkspace studyId={study.id} studyTitle={study.title} canWrite={can(role, "write")} initial={grade.outcomes} facts={{ ...grade.facts, ...Object.fromEntries(saved.map((s) => [s.id, s])) }}
            analyses={saved.map((s) => ({ id: s.id, title: s.title }))} extractionOutcomes={(form?.outcomes ?? []).map((o) => o.name)} />
        )}
      </main>
    </div>
  );
}
