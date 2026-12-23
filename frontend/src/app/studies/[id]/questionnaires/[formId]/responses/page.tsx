import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Flag } from "lucide-react";
import { StudyNav } from "@/components/study-nav";
import { Hint } from "@/components/ds/hint";
import { isUuid } from "@/lib/collab/roles";
import { questionsOf, recordProblems } from "@/lib/data-collection/entry";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";

const FILTERS = [["all", "All"], ["problems", "With problems"], ["flagged", "Flagged"], ["void", "Voided"]] as const;
type Filter = (typeof FILTERS)[number][0];
const PAGE = 100;

// Response management (reorganisation plan, PR 21): every response to a form, checked against its questionnaire version.
export default async function ResponsesPage({ params, searchParams }: { params: Promise<{ id: string; formId: string }>; searchParams: Promise<{ show?: string; page?: string }> }) {
  const { id: studyId, formId } = await params;
  const sp = await searchParams;
  if (!isUuid(formId)) notFound();
  const show: Filter = FILTERS.some(([k]) => k === sp.show) ? (sp.show as Filter) : "all";
  const page = Math.max(0, Math.min(500, Number.parseInt(sp.page ?? "0", 10) || 0));
  const supabase = await createClient();
  const [profile, { data: form }] = await Promise.all([
    getCurrentProfile(),
    supabase.from("dc_forms").select("id, title, status").eq("id", formId).eq("study_id", studyId).maybeSingle(),
  ]);
  if (!profile) redirect("/login");
  if (!form) notFound();

  // "*" so the page still opens before double entry (verified_at) is in the database.
  let query = supabase.from("dc_responses").select("*").eq("form_id", formId).order("record_number", { ascending: false });
  if (show === "void") query = query.eq("status", "void");
  else query = query.neq("status", "void");
  if (show === "flagged") query = query.eq("flagged", true);
  const { data: rows } = await query.range(page * PAGE, page * PAGE + PAGE - 1);

  // Each response is checked against the questionnaire version it was entered on.
  const versionIds = [...new Set((rows ?? []).map((r) => r.questionnaire_version_id as string).filter(Boolean))];
  const { data: versions } = versionIds.length ? await supabase.from("study_questionnaire_versions").select("id, definition").in("id", versionIds) : { data: [] };
  const qsByVersion = new Map((versions ?? []).map((v) => [v.id as string, questionsOf(v.definition)]));
  const list = (rows ?? []).map((r) => {
    const qs = qsByVersion.get(r.questionnaire_version_id as string);
    return { ...r, problems: qs ? recordProblems(qs, r.answers as Record<string, unknown>) : [] };
  }).filter((r) => show !== "problems" || r.problems.length > 0);
  const base = `/studies/${studyId}/questionnaires/${formId}/responses`;

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        <StudyNav studyId={studyId} active="questionnaires" />
        <p className="text-xs text-navy/60"><Link href={`/studies/${studyId}/questionnaires`} className="underline">Questionnaires</Link></p>
        <h1 className="mt-1 text-lg font-semibold text-navy">Responses: {form.title}</h1>
        <Hint className="mt-1">
          <p>Each response is checked with the questionnaire&apos;s own rules: required answers, ranges and skip logic. Open one to edit its answers (a reason is kept in its history), flag it for a second look, or void it. Voided responses are kept but left out of counts and datasets.</p>
        </Hint>
        <nav aria-label="Filter responses" className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={k === "all" ? base : `${base}?show=${k}`} aria-current={show === k ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-xs ${show === k ? "border-cobalt bg-cobalt text-white" : "border-line text-navy/75"}`}>{label}</Link>
          ))}
        </nav>
        {list.length === 0 ? (
          <p className="mt-6 text-sm text-navy/65">No responses here.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {list.map((r) => (
              <li key={r.id as string}>
                <Link href={`${base}/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white p-3 hover:border-cobalt">
                  <span className="text-sm text-navy">
                    <span className="font-medium">Record {r.record_number as number}</span>
                    <span className="ml-2 text-xs text-navy/60">{new Date(r.created_at as string).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                    {r.problems.length > 0 && <span className="block text-xs text-amber-800">{r.problems.length} problem{r.problems.length === 1 ? "" : "s"}: {r.problems[0]}</span>}
                  </span>
                  <span className="flex items-center gap-2 text-xs">
                    {r.flagged && <span className="inline-flex items-center gap-1 text-amber-800"><Flag className="h-3.5 w-3.5" aria-hidden="true" />Flagged</span>}
                    {r.status === "void" && <span className="text-navy/55">Voided</span>}
                    {(r as { verified_at?: string | null }).verified_at && <span className="text-green-800">Verified</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex justify-between text-xs">
          {page > 0 ? <Link href={`${base}?${new URLSearchParams({ ...(show !== "all" ? { show } : {}), page: String(page - 1) })}`} className="text-cobalt underline">Newer</Link> : <span />}
          {(rows ?? []).length === PAGE && <Link href={`${base}?${new URLSearchParams({ ...(show !== "all" ? { show } : {}), page: String(page + 1) })}`} className="text-cobalt underline">Older</Link>}
        </div>
      </main>
    </div>
  );
}
