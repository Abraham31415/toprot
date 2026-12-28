import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { StudyNav } from "@/components/study-nav";
import { Hint } from "@/components/ds/hint";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { tieState, type LinkVersion } from "@/lib/protocol/questionnaire-link";
import { allowanceMeters, formAllowance, formState, type DcForm, type DcUsage } from "@/lib/data-collection/forms";
import { UsageMeter } from "@/components/ds/usage-meter";
import { FormControls } from "./form-controls";
import { PublicLinkPanel } from "./public-link-panel";
import { ToDatasetButton } from "./to-dataset-button";
import { RoundLabel } from "./round-label";
import { MoveQuestionnaire } from "./move-questionnaire";
import { listWritableStudies } from "@/lib/collab/access";
import { defaultConsent } from "@/lib/data-collection/public-link";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { More } from "@/components/ds/more";

// Research execution's first tab (reorganisation plan, PR 17): the project's questionnaires, each tied to the protocol in force.
export default async function QuestionnairesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }, versionsRes, { data: qs }] = await Promise.all([
    getCurrentProfile(),
    supabase.from("studies").select("*").eq("id", studyId).maybeSingle(),
    // "*" so the page opens before the REC mark columns exist.
    supabase.from("protocol_versions").select("*").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }),
    supabase
      .from("study_questionnaires")
      .select("id, title, updated_at, study_questionnaire_versions(id, version_number, question_count, protocol_version_id)")
      .eq("study_id", studyId)
      .order("updated_at", { ascending: false })
      .limit(50),
  ]);
  if (!profile) redirect("/login");
  if (!study) notFound();
  const role = await roleOf(supabase, studyId);
  const canWrite = can(role, "write");
  // A data collection project (PR 25) can move its questionnaires into a research project the user can edit.
  const isCollection = (study as { kind?: string }).kind === "collection";
  let moveTargets: { id: string; title: string }[] = [];
  if (isCollection && role === "owner") {
    const writable = (await listWritableStudies()).filter((s) => s.id !== studyId);
    const { data: kinds } = writable.length ? await supabase.from("studies").select("id, kind").in("id", writable.map((s) => s.id)) : { data: [] };
    const research = new Set((kinds ?? []).filter((k) => k.kind === "study").map((k) => k.id as string));
    moveTargets = writable.filter((s) => research.has(s.id));
  }
  // Published forms and the plan's allowance (PR 19). Errors (the tables not in the database yet) leave both empty.
  const [{ data: formRows }, usageRes] = await Promise.all([
    // "*" so the page still opens before the public link columns (PR 22) exist.
    supabase.from("dc_forms").select("*").eq("study_id", studyId),
    supabase.rpc("dc_usage", { p_study: studyId }),
  ]);
  const forms = new Map(((formRows ?? []) as DcForm[]).map((f) => [f.questionnaire_id, f]));
  // Responses per form (PR 20), counted from the rows the member can read.
  const counts = forms.size ? await supabase.rpc("dc_form_counts", { p_study: studyId }) : { data: null, error: null };
  const responseCounts = new Map<string, number>(Object.entries((counts.error ? null : (counts.data as Record<string, number> | null)) ?? {}));
  const usage = usageRes.error ? null : (usageRes.data as DcUsage);
  const allowance = formAllowance(usage);
  const meters = allowanceMeters(usage);
  const versions = ((versionsRes.data ?? []) as LinkVersion[]).map(({ id, version_number, status, rec_approved_on }) => ({ id, version_number, status, rec_approved_on }));
  const questionnaires = (qs ?? []).map((q) => {
    const vs = (q.study_questionnaire_versions as { id: string; version_number: number; question_count: number; protocol_version_id: string | null }[] | null) ?? [];
    const latest = vs.reduce<(typeof vs)[number] | null>((a, v) => (!a || v.version_number > a.version_number ? v : a), null);
    const form = forms.get(q.id as string) ?? null;
    const formVersion = form ? vs.find((v) => v.id === form.questionnaire_version_id)?.version_number ?? null : null;
    return {
      id: q.id as string, title: q.title as string, updatedAt: q.updated_at as string, version: latest?.version_number ?? 0, count: latest?.question_count ?? 0,
      tie: tieState(latest?.protocol_version_id ?? null, versions), form, state: formState(form, latest?.id ?? null, latest?.version_number ?? 0, formVersion),
    };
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
          <p>Publish for entry opens a form for data entry on the questionnaire&apos;s latest saved version. Close it to stop new responses; the ones you have stay. Your plan sets how many forms can be open at once and how many responses a month you can collect. Responses also count toward your plan&apos;s storage, the same total your datasets and project documents use.</p>
          <p>Send to Data Studio turns the responses into a dataset with the codebook&apos;s labels; Update dataset adds a new version with the latest responses. Protocol variables with the same name are linked to their columns.</p>
        </Hint>
        {meters.length > 0 && (
          <div className="mt-3 grid gap-3 rounded-lg border border-line bg-white p-3 sm:grid-cols-2">
            {meters.map((m) => <UsageMeter key={m.label} {...m} />)}
          </div>
        )}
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
                  {q.form && <RoundLabel studyId={studyId} formId={q.form.id} label={(q.form as { round_label?: string | null }).round_label ?? null} canWrite={canWrite} />}
                  <span className={`block text-xs ${q.tie.kind === "approved" ? "text-green-800" : q.tie.kind === "locked" ? "text-navy/60" : "text-amber-800"}`}>{q.tie.text}</span>
                  {allowance && <span className={`block text-xs ${q.form?.status === "open" ? "font-medium text-cobalt" : "text-navy/60"}`}>{q.state.label}{q.form ? ` · ${responseCounts.get(q.form.id) ?? 0} response${responseCounts.get(q.form.id) === 1 ? "" : "s"}` : ""}{q.state.newer ? "; a newer version is saved" : ""}</span>}
                </span>
                <span className="flex flex-col items-end gap-2">
                  <Link href={`${builder}&questionnaire=${q.id}`} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    {canWrite ? "Open and edit" : "Open"}
                  </Link>
                  {canWrite && q.form?.status === "open" && (
                    <Link href={`/studies/${studyId}/questionnaires/${q.form.id}/enter`} className="rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white">Enter data</Link>
                  )}
                  {canWrite && allowance && (
                    <FormControls studyId={studyId} questionnaireId={q.id} formId={q.form?.id ?? null} status={q.form?.status ?? null} newer={q.state.newer} full={!!allowance.full} />
                  )}
                  {q.form && (canWrite || (responseCounts.get(q.form.id) ?? 0) > 0) && (
                    <span className="flex flex-wrap items-center justify-end gap-2 text-xs">
                      <More label="More" className="justify-end">
                        {q.form && (responseCounts.get(q.form.id) ?? 0) > 0 && (
                          <Link href={`/studies/${studyId}/questionnaires/${q.form.id}/responses`} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">Responses</Link>
                        )}
                        {canWrite && q.form && (responseCounts.get(q.form.id) ?? 0) > 0 && (
                          <ToDatasetButton studyId={studyId} formId={q.form.id} datasetId={(q.form as { dataset_id?: string | null }).dataset_id ?? null} />
                        )}
                        {canWrite && q.form && (
                          <Link href={`/studies/${studyId}/questionnaires/${q.form.id}/collectors`} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">Collectors{usage?.team_tools ? "" : " (Advanced)"}</Link>
                        )}
                      </More>
                    </span>
                  )}
                </span>
                {moveTargets.length > 0 && <MoveQuestionnaire studyId={studyId} questionnaireId={q.id} targets={moveTargets} />}
                {canWrite && q.form?.status === "open" && q.form.public_on !== undefined && (
                  <PublicLinkPanel studyId={studyId} formId={q.form.id} token={q.form.public_token ?? null} on={!!q.form.public_on} consent={q.form.consent_text ?? ""}
                    maxResponses={q.form.max_responses ?? null} closesOn={q.form.closes_on ?? null} defaultConsentText={defaultConsent(q.title)} />
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
