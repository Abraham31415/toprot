import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { OUTPUT_ORDER } from "@/lib/protocol/outputs";
import { computeCompletion } from "@/lib/protocol/completion";
import { buildInitialSnapshot } from "@/lib/protocol/quality";
import type { ObjectiveRow, ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import { OutputRow } from "./output-row";
import { ProsperoAnswers } from "./prospero-answers";
import { designFamily } from "@/lib/protocol/design-details";
import { prosperoAnswers } from "@/lib/review/prospero";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";

export default async function OutputsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title, owner_id, current_enrollment").eq("id", studyId).single()]);
  if (!profile) redirect("/login");

  if (!study) notFound();

  const { data: version } = await supabase
    .from("protocol_versions")
    .select("*")
    .eq("study_id", studyId)
    .in("status", ["draft", "registered"])
    .order("version_number", { ascending: false })
    .limit(1)
    .single();

  if (!version) notFound();

  const [{ data: objectives }, { data: variables }] = await Promise.all([
    supabase.from("protocol_objectives").select("*").eq("protocol_version_id", version.id),
    supabase.from("protocol_variables").select("*").eq("protocol_version_id", version.id),
  ]);
  const completion = computeCompletion(
    buildInitialSnapshot(
      version as ProtocolVersionRow,
      (objectives ?? []) as ObjectiveRow[],
      (variables ?? []) as VariableRow[],
      study.current_enrollment,
    ),
  );
  const incomplete = completion.sections.filter((s) => !s.complete);

  const { data: outputs } = await supabase
    .from("generated_outputs")
    .select("id, output_type, file_path, file_format, generated_at")
    .eq("protocol_version_id", version.id)
    .order("generated_at", { ascending: false });

  const latestByType = new Map<string, NonNullable<typeof outputs>[number]>();
  for (const o of outputs ?? []) {
    if (!latestByType.has(o.output_type)) latestByType.set(o.output_type, o);
  }

  const isOwner = can(await roleOf(supabase, study.id), "write"); // may edit: owner or editor

  // Questionnaires saved from the Questionnaire Builder, newest first, with their latest version.
  const { data: qs } = await supabase
    .from("study_questionnaires")
    .select("id, title, updated_at, study_questionnaire_versions(version_number, question_count)")
    .eq("study_id", studyId)
    .order("updated_at", { ascending: false })
    .limit(20);
  const questionnaires = (qs ?? []).map((q) => {
    const vs = (q.study_questionnaire_versions as { version_number: number; question_count: number }[] | null) ?? [];
    const latest = vs.reduce<{ version_number: number; question_count: number } | null>((a, v) => (!a || v.version_number > a.version_number ? v : a), null);
    return { id: q.id as string, title: q.title as string, updatedAt: q.updated_at as string, version: latest?.version_number ?? 0, count: latest?.question_count ?? 0 };
  });

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-3xl px-6 py-10">
        <StudyNav studyId={study.id} active="outputs" />
        <h1 className="text-xl font-semibold text-navy">
          Generated outputs
        </h1>
        <p className="mt-1 text-sm text-navy/65">
          {study.title} · Protocol v{version.version_number} ({version.status})
        </p>

        <div
          className={`mt-4 rounded-lg border p-3 text-sm ${
            incomplete.length
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-cobalt/30 bg-teal/5 text-navy/85"
          }`}
        >
          {incomplete.length ? (
            <>
              <p className="font-medium">Your protocol is {completion.percent}% complete.</p>
              <p className="mt-1">
                Documents are generated from the saved protocol, so anything still missing may leave gaps. Still needed:{" "}
                {incomplete.map((s) => s.key.replaceAll("_", " ")).join(", ")}. Regenerate a document after you change the protocol.
              </p>
            </>
          ) : (
            <p>All protocol sections are filled in. Regenerate a document after you change the protocol. Always review generated documents before use.</p>
          )}
        </div>

        <div className="mt-6 flex flex-col gap-3">
          {OUTPUT_ORDER.map((type) => (
            <OutputRow
              key={type}
              outputType={type}
              studyId={study.id}
              versionId={version.id}
              existing={latestByType.get(type) ?? null}
              canGenerate={isOwner}
            />
          ))}
        </div>

        {designFamily(version.study_design as string | null) === "systematic_review" && (() => {
          const p = prosperoAnswers(version as ProtocolVersionRow, (objectives ?? []) as ObjectiveRow[]);
          return <ProsperoAnswers answers={p.answers} missing={p.missing} title={(version.study_title as string | null) || study.title} />;
        })()}

        <section className="mt-8" aria-labelledby="questionnaires-heading">
          <h2 id="questionnaires-heading" className="text-base font-semibold text-navy">Questionnaires</h2>
          {questionnaires.length === 0 ? (
            <p className="mt-1 text-sm text-navy/65">
              None saved yet. Build one in the <Link href="/tools/questionnaire-builder" className="font-medium text-cobalt underline">Questionnaire Builder</Link> and save it to this project. Saved questionnaires go into the ethics package and the publication package.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {questionnaires.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white p-3">
                  <span className="min-w-0 text-sm text-navy">
                    <span className="block font-medium">{q.title}</span>
                    <span className="text-xs text-navy/60">Version {q.version} · {q.count} question{q.count === 1 ? "" : "s"} · {new Date(q.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </span>
                  <Link href={`/tools/questionnaire-builder?study=${study.id}&questionnaire=${q.id}`} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    {isOwner ? "Open and edit" : "Open"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
