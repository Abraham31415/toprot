import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { StudyNav } from "@/components/study-nav";
import { Hint } from "@/components/ds/hint";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { tieState, type LinkVersion } from "@/lib/protocol/questionnaire-link";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";

// Research execution's first tab (reorganisation plan, PR 17): the project's questionnaires, each tied to the protocol in force.
export default async function QuestionnairesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }, versionsRes, { data: qs }] = await Promise.all([
    getCurrentProfile(),
    supabase.from("studies").select("id, title").eq("id", studyId).maybeSingle(),
    // "*" so the page opens before the REC mark columns exist.
    supabase.from("protocol_versions").select("*").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }),
    supabase
      .from("study_questionnaires")
      .select("id, title, updated_at, study_questionnaire_versions(version_number, question_count, protocol_version_id)")
      .eq("study_id", studyId)
      .order("updated_at", { ascending: false })
      .limit(50),
  ]);
  if (!profile) redirect("/login");
  if (!study) notFound();
  const canWrite = can(await roleOf(supabase, studyId), "write");
  const versions = ((versionsRes.data ?? []) as LinkVersion[]).map(({ id, version_number, status, rec_approved_on }) => ({ id, version_number, status, rec_approved_on }));
  const questionnaires = (qs ?? []).map((q) => {
    const vs = (q.study_questionnaire_versions as { version_number: number; question_count: number; protocol_version_id: string | null }[] | null) ?? [];
    const latest = vs.reduce<(typeof vs)[number] | null>((a, v) => (!a || v.version_number > a.version_number ? v : a), null);
    return { id: q.id as string, title: q.title as string, updatedAt: q.updated_at as string, version: latest?.version_number ?? 0, count: latest?.question_count ?? 0, tie: tieState(latest?.protocol_version_id ?? null, versions) };
  });
  const builder = `/tools/questionnaire-builder?study=${studyId}`;

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <StudyNav studyId={studyId} active="questionnaires" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-navy">Questionnaires</h1>
          {canWrite && (
            <Link href={builder} className="rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white">New questionnaire</Link>
          )}
        </div>
        <Hint className="mt-1">
          <p>Build a questionnaire in the Questionnaire Builder and save it to this project. Every save is a new version, tied to the protocol in force: the locked version once there is one.</p>
          <p>A questionnaire saved against an older protocol version is flagged; open it and save again to tie it to the current one.</p>
        </Hint>
        {questionnaires.length === 0 ? (
          <div className="mt-6 flex flex-col items-center gap-2 rounded-lg border border-dashed border-line p-6 text-center text-sm text-navy/70">
            <ClipboardList className="h-6 w-6 text-navy/40" aria-hidden="true" />
            <p>No questionnaires yet.</p>
            {canWrite && <Link href={builder} className="font-medium text-cobalt underline">Build one in the Questionnaire Builder</Link>}
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {questionnaires.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white p-3">
                <span className="min-w-0 flex-1 text-sm text-navy">
                  <span className="block font-medium">{q.title}</span>
                  <span className="block text-xs text-navy/60">Version {q.version} · {q.count} question{q.count === 1 ? "" : "s"} · {new Date(q.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                  <span className={`block text-xs ${q.tie.kind === "approved" ? "text-green-800" : q.tie.kind === "locked" ? "text-navy/60" : "text-amber-800"}`}>{q.tie.text}</span>
                </span>
                <Link href={`${builder}&questionnaire=${q.id}`} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                  {canWrite ? "Open and edit" : "Open"}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
