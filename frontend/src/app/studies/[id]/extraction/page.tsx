import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { cleanFields, type ExtractionValues } from "@/lib/review/extraction";
import { includedStudies } from "@/lib/review/included";
import { ExtractionWorkspace, type StudyRecord } from "./workspace";

export const metadata = { title: "Data extraction" };

export default async function ExtractionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [form, recs, studies, role] = await Promise.all([
    supabase.from("review_extraction_forms").select("fields, dataset_id").eq("study_id", studyId).maybeSingle(),
    supabase.from("review_extraction_records").select("reference_id, values, extracted_by, checked_by, updated_at").eq("study_id", studyId).limit(5000),
    includedStudies(supabase, studyId),
    roleOf(supabase, studyId),
  ]);
  const unavailable = !!(form.error || recs.error);
  const c = cleanFields(form.data?.fields ?? []);
  const byRef = new Map((recs.data ?? []).map((r) => [r.reference_id as string, r]));
  const people = [...new Set((recs.data ?? []).flatMap((r) => [r.extracted_by, r.checked_by]).filter(Boolean) as string[])];
  const { data: names } = people.length ? await supabase.from("profiles").select("id, full_name").in("id", people) : { data: [] };
  const nameOf = new Map((names ?? []).map((p) => [p.id as string, ((p.full_name as string) || "A reviewer").trim()]));
  const records: StudyRecord[] = studies.map((s) => {
    const r = byRef.get(s.id);
    return {
      ...s, values: (r?.values ?? {}) as ExtractionValues, saved: !!r,
      extractedBy: (r?.extracted_by as string | null) ?? null, checkedBy: (r?.checked_by as string | null) ?? null,
    };
  });

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <StudyNav studyId={study.id} active="extraction" />
        <h1 className="text-xl font-semibold text-navy">Data extraction</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        {unavailable ? (
          <p role="alert" className="mt-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Data extraction is not available yet. The database update that adds it has not been applied.
          </p>
        ) : (
          <ExtractionWorkspace
            studyId={study.id} studyTitle={study.title} canWrite={can(role, "write")} userId={profile.id}
            initialFields={c.ok ? c.fields : []} records={records} names={Object.fromEntries(nameOf)} datasetId={(form.data?.dataset_id as string | null) ?? null}
          />
        )}
      </main>
    </div>
  );
}
