import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { includedStudies } from "@/lib/review/included";
import { toolFromProtocol } from "@/lib/review/rob";
import { linkedPdfs } from "@/lib/review/pdf-passages";
import type { RobSuggestion } from "@/lib/review/rob-suggest";
import { RobWorkspace } from "./workspace";
import type { SavedAssessment } from "./actions";

export const metadata = { title: "Risk of bias" };

export default async function RiskOfBiasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [rows0, studies, role, protocol, settings, pdfs, robSaved] = await Promise.all([
    supabase.from("review_rob_assessments").select("id, reference_id, tool, outcome, answers, overall, assessed_by, checked_by, reviewer_id").eq("study_id", studyId).order("updated_at").limit(5000),
    includedStudies(supabase, studyId),
    roleOf(supabase, studyId),
    supabase.from("protocol_versions").select("design_details").eq("study_id", studyId).in("status", ["draft", "registered"]).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("study_review_settings").select("dual_extraction").eq("study_id", studyId).maybeSingle(),
    linkedPdfs(supabase, studyId),
    // The signed-in person's own AI suggestions. Missing before 20270323090000_review_ai_fulltext_rob.sql: then there are none.
    supabase.from("review_ai_suggestions").select("reference_id, tool, outcome, payload").eq("study_id", studyId).eq("kind", "rob").eq("created_by", profile.id).limit(5000),
  ]);
  const aiSuggestions: Record<string, RobSuggestion[]> = Object.fromEntries(((robSaved.data ?? []) as { reference_id: string; tool: string; outcome: string; payload: { suggestions?: RobSuggestion[] } }[])
    .filter((x) => Array.isArray(x.payload?.suggestions)).map((x) => [`${x.reference_id}:${x.tool}:${x.outcome}`, x.payload.suggestions!]));
  // Before 20270319090000_review_dual_extraction.sql assessments have no reviewer: read them without it.
  const perReviewer = !rows0.error;
  const rows = perReviewer ? rows0 : await supabase.from("review_rob_assessments").select("id, reference_id, tool, outcome, answers, overall, assessed_by, checked_by").eq("study_id", studyId).order("updated_at").limit(5000);
  const all: SavedAssessment[] = (rows.data ?? []).map((d) => ({
    id: d.id as string, referenceId: d.reference_id as string, tool: d.tool as string, outcome: (d.outcome as string) ?? "", answers: d.answers,
    overall: (d.overall as string | null) ?? null, assessedBy: (d.assessed_by as string | null) ?? null, checkedBy: (d.checked_by as string | null) ?? null,
    reviewerId: ((d as { reviewer_id?: string | null }).reviewer_id) ?? null,
  }));
  // Another reviewer's own assessment of a study reaches the browser only once the signed-in person has made their own with the same
  // tool, so the two judgements stay independent.
  const mineFor = new Set(all.filter((x) => x.reviewerId === profile.id).map((x) => `${x.referenceId}:${x.tool}`));
  const assessments = all.filter((x) => !x.reviewerId || x.reviewerId === profile.id || mineFor.has(`${x.referenceId}:${x.tool}`));
  const hidden = all.filter((x) => x.reviewerId && x.reviewerId !== profile.id && !mineFor.has(`${x.referenceId}:${x.tool}`)).map((x) => ({ referenceId: x.referenceId, tool: x.tool, reviewerId: x.reviewerId! }));
  const people = [...new Set(all.flatMap((x) => [x.assessedBy, x.checkedBy, x.reviewerId]).filter(Boolean) as string[])];
  const { data: names } = people.length ? await supabase.from("profiles").select("id, full_name").in("id", people) : { data: [] };
  const details = (protocol.data?.design_details ?? {}) as Record<string, unknown>;
  const planned = toolFromProtocol(typeof details.risk_of_bias_tool === "string" ? details.risk_of_bias_tool : "");

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <StudyNav studyId={study.id} active="risk-of-bias" />
        <h1 className="text-xl font-semibold text-navy">Risk of bias</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        {rows.error ? (
          <p role="alert" className="mt-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Risk of bias is not available yet. The database update that adds it has not been applied.
          </p>
        ) : (
          <RobWorkspace
            studyId={study.id} studyTitle={study.title} canWrite={can(role, "write")} userId={profile.id} studies={studies} initial={assessments}
            names={Object.fromEntries((names ?? []).map((p) => [p.id as string, ((p.full_name as string) || "A reviewer").trim()]))}
            plannedTool={planned ?? (assessments[0]?.tool as never) ?? "rob2"}
            dual={perReviewer && !!(settings.data as { dual_extraction?: boolean } | null)?.dual_extraction} hidden={hidden}
            pdfs={pdfs} aiSuggestions={aiSuggestions}
          />
        )}
      </main>
    </div>
  );
}
