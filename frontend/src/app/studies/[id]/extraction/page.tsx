import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import type { ExtractionValues } from "@/lib/review/extraction";
import { formState } from "@/lib/review/extraction-server";
import { allRows } from "@/lib/supabase/all-rows";
import { includedStudies } from "@/lib/review/included";
import { ExtractionWorkspace, type StudyRecord } from "./workspace";

export const metadata = { title: "Data extraction" };

type RecRow = { reference_id: string; values: ExtractionValues; extracted_by: string | null; checked_by: string | null; reviewer_id?: string | null };
/** Before 20270319090000_review_dual_extraction.sql records have no reviewer column. */
const REC_COLUMNS = ["id, reference_id, values, extracted_by, checked_by", "id, reference_id, values, extracted_by, checked_by, reviewer_id"] as const;

export default async function ExtractionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [form, studies, role] = await Promise.all([formState(supabase, studyId), includedStudies(supabase, studyId), roleOf(supabase, studyId)]);
  const recs = form
    ? await allRows<RecRow>((from, to) =>
      supabase.from("review_extraction_records").select(REC_COLUMNS[form.perReviewer ? 1 : 0]).eq("study_id", studyId).order("id").range(from, to) as unknown as PromiseLike<{ data: RecRow[] | null; error: unknown }>)
    : { data: [], error: null };
  const unavailable = !form || !!recs.error;
  const agreed = new Map(recs.data.filter((r) => !r.reviewer_id).map((r) => [r.reference_id, r]));
  // Each reviewer's own copy. Another reviewer's values reach the browser only once the signed-in person has saved their own copy of
  // that study, so the two extractions stay independent.
  const copiesOf = new Map<string, { reviewerId: string; values: ExtractionValues }[]>();
  for (const r of recs.data) if (r.reviewer_id) (copiesOf.get(r.reference_id) ?? copiesOf.set(r.reference_id, []).get(r.reference_id)!).push({ reviewerId: r.reviewer_id, values: r.values ?? {} });
  const people = [...new Set(recs.data.flatMap((r) => [r.extracted_by, r.checked_by, r.reviewer_id]).filter(Boolean) as string[])];
  const { data: names } = people.length ? await supabase.from("profiles").select("id, full_name").in("id", people) : { data: [] };
  const nameOf = new Map((names ?? []).map((p) => [p.id as string, ((p.full_name as string) || "A reviewer").trim()]));
  const records: StudyRecord[] = studies.map((s) => {
    const r = agreed.get(s.id);
    const copies = copiesOf.get(s.id) ?? [];
    const own = copies.find((c) => c.reviewerId === profile.id) ?? null;
    return {
      ...s, values: (r?.values ?? {}) as ExtractionValues, saved: !!r,
      extractedBy: (r?.extracted_by as string | null) ?? null, checkedBy: (r?.checked_by as string | null) ?? null,
      own: own ? own.values : null,
      others: copies.filter((c) => c.reviewerId !== profile.id).map((c) => ({ reviewerId: c.reviewerId, values: own ? c.values : null })),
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
            initialFields={form!.fields} initialOutcomes={form!.outcomes} records={records} names={Object.fromEntries(nameOf)} datasetId={form!.datasetId}
            dual={form!.dual} perReviewer={form!.perReviewer}
          />
        )}
      </main>
    </div>
  );
}
