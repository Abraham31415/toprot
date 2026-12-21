import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can, isUuid } from "@/lib/collab/roles";
import { fromRecord, questionsOf, recordProblems } from "@/lib/data-collection/entry";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { ResponseView } from "./response-view";

// One response (reorganisation plan, PR 21): its answers, problems, flag and void, editing with a reason, and its history.
export default async function ResponsePage({ params }: { params: Promise<{ id: string; formId: string; responseId: string }> }) {
  const { id: studyId, formId, responseId } = await params;
  if (!isUuid(formId) || !isUuid(responseId)) notFound();
  const supabase = await createClient();
  const [profile, { data: r }, { data: history }] = await Promise.all([
    getCurrentProfile(),
    supabase.from("dc_responses").select("id, form_id, record_number, created_at, status, flagged, flag_note, void_reason, answers, questionnaire_version_id").eq("id", responseId).eq("study_id", studyId).eq("form_id", formId).maybeSingle(),
    supabase.from("dc_response_audit").select("id, action, changes, reason, at").eq("response_id", responseId).order("at", { ascending: false }).limit(100),
  ]);
  if (!profile) redirect("/login");
  if (!r) notFound();
  const canWrite = can(await roleOf(supabase, studyId), "write");
  const { data: version } = await supabase.from("study_questionnaire_versions").select("definition").eq("id", r.questionnaire_version_id).maybeSingle();
  const qs = questionsOf(version?.definition);
  const record = r.answers as Record<string, unknown>;
  const language = (version?.definition as { language?: string } | null)?.language ?? "";

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-xl px-4 py-6 sm:px-6 sm:py-10">
        <StudyNav studyId={studyId} active="questionnaires" />
        <p className="text-xs text-navy/60"><Link href={`/studies/${studyId}/questionnaires/${formId}/responses`} className="underline">All responses</Link></p>
        <h1 className="mt-1 text-lg font-semibold text-navy">Record {r.record_number as number}</h1>
        <p className="text-xs text-navy/60">Entered {new Date(r.created_at as string).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
        {!qs ? (
          <p className="mt-6 text-sm text-red-700">This response&apos;s questionnaire could not be read.</p>
        ) : (
          <ResponseView
            studyId={studyId} formId={formId} responseId={responseId} canWrite={canWrite} language={language} questions={qs}
            answersByVariable={Object.fromEntries(Object.entries(record).map(([k, v]) => [k, String(v ?? "")]))}
            initial={fromRecord(qs, record)} problems={recordProblems(qs, record)}
            status={r.status as string} flagged={!!r.flagged} flagNote={(r.flag_note as string | null) ?? ""} voidReason={(r.void_reason as string | null) ?? ""}
            history={(history ?? []).map((h) => ({ id: String(h.id), action: h.action as string, changes: (h.changes ?? {}) as Record<string, { from: unknown; to: unknown }>, reason: (h.reason as string | null) ?? "", at: h.at as string }))}
          />
        )}
      </main>
    </div>
  );
}
