import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can, isUuid } from "@/lib/collab/roles";
import { questionsOf } from "@/lib/data-collection/entry";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { EntryForm } from "./entry-form";

// Web data entry for team members (reorganisation plan, PR 20): one question at a time, as in the builder's preview.
export default async function EnterDataPage({ params }: { params: Promise<{ id: string; formId: string }> }) {
  const { id: studyId, formId } = await params;
  if (!isUuid(formId)) notFound();
  const supabase = await createClient();
  const [profile, { data: form }] = await Promise.all([
    getCurrentProfile(),
    supabase.from("dc_forms").select("id, title, status, questionnaire_version_id").eq("id", formId).eq("study_id", studyId).maybeSingle(),
  ]);
  if (!profile) redirect(`/login?next=${encodeURIComponent(`/studies/${studyId}/questionnaires/${formId}/enter`)}`);
  if (!form) notFound();
  const canWrite = can(await roleOf(supabase, studyId), "write");
  const { data: version } = await supabase.from("study_questionnaire_versions").select("definition, version_number").eq("id", form.questionnaire_version_id).maybeSingle();
  const qs = questionsOf(version?.definition);
  const language = (version?.definition as { language?: string } | null)?.language ?? "";
  const { count } = await supabase.from("dc_responses").select("id", { count: "exact", head: true }).eq("form_id", formId).neq("status", "void");

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-xl px-4 py-6 sm:px-6 sm:py-10">
        <StudyNav studyId={studyId} active="questionnaires" />
        <p className="text-xs text-navy/60"><Link href={`/studies/${studyId}/questionnaires`} className="underline">Questionnaires</Link></p>
        <h1 className="mt-1 text-lg font-semibold text-navy">{form.title}</h1>
        <p className="text-xs text-navy/60">Version {version?.version_number ?? "?"} · {count ?? 0} response{count === 1 ? "" : "s"} so far</p>
        {!canWrite ? (
          <p className="mt-6 text-sm text-navy/70">Only the project&apos;s owner and editors can enter data.</p>
        ) : form.status !== "open" ? (
          <p className="mt-6 text-sm text-navy/70">This form is closed, so it takes no new responses.</p>
        ) : !qs ? (
          <p className="mt-6 text-sm text-red-700">This form&apos;s questionnaire could not be read.</p>
        ) : (
          <EntryForm studyId={studyId} formId={formId} questions={qs} language={language} />
        )}
      </main>
    </div>
  );
}
