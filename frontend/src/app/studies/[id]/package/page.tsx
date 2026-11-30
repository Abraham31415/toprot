import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { PackageDownload } from "./package-download";

export const metadata = { title: "Publication package" };

/** Lists what the publication package will hold and offers it as one ZIP. Counts come from what this person can read. */
export default async function PackagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const supabase = await createClient();
  const { data: study } = await supabase.from("studies").select("id, title").eq("id", studyId).single();
  if (!study) notFound();

  const head = { count: "exact" as const, head: true };
  const [refs, linked, manuscripts, versions, datasets, analyses] = await Promise.all([
    supabase.from("study_references").select("id", head).eq("study_id", studyId),
    supabase.rpc("study_linked_references", { p_study: studyId }),
    supabase.from("manuscripts").select("id", head).eq("study_id", studyId),
    supabase.from("protocol_versions").select("id").eq("study_id", studyId),
    supabase.from("ds_datasets").select("id", head).eq("study_id", studyId).is("deleted_at", null),
    supabase.from("ds_analyses").select("id", head).eq("study_id", studyId).eq("status", "completed"),
  ]);
  const versionIds = (versions.data ?? []).map((v) => v.id as string);
  const outputs = versionIds.length
    ? (await supabase.from("generated_outputs").select("output_type").in("protocol_version_id", versionIds).limit(500)).data ?? []
    : [];

  const counts = {
    references: (refs.count ?? 0) + ((linked.data as unknown[] | null)?.length ?? 0),
    manuscripts: manuscripts.count ?? 0,
    documents: new Set(outputs.map((o) => o.output_type as string)).size,
    analyses: analyses.count ?? 0,
    datasets: datasets.count ?? 0,
  };

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-4xl px-6 py-10">
        <StudyNav studyId={study.id} active="package" />
        <h1 className="text-xl font-semibold text-navy">Publication package</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <p className="mt-3 text-sm text-navy/65">
          One ZIP file with this study&apos;s references, manuscripts, protocol documents and analyses, ready to archive or hand to a journal or supervisor. Check every file before you submit it.
        </p>
        <PackageDownload studyId={study.id} counts={counts} />
      </main>
    </div>
  );
}
