import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Check } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { StudyNav } from "@/components/study-nav";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import {
  PROTOCOL_SWITCH_LABEL, REC_SWITCH_LABEL, STAGE_LABEL, cleanStageSettings, effectiveStage, nextStage, resolvePathway, stageNextStep, stagePurpose,
  stageSwitches,
} from "@/lib/protocol/pathways";
import { stageHref } from "@/lib/protocol/stage-tabs";
import { StageControls, StageSwitches } from "./stage-tracker";
import { MoveToTeam } from "./move-to-team";
import { createAdminClient } from "@/lib/supabase/admin";

// The project's home page: where the project is in its pathway, and what comes next. Opened from the dashboard and the breadcrumb.

export default async function StudyOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  const [profile, { data: study }, { data: version }] = await Promise.all([
    getCurrentProfile(),
    // "*" so the page still opens if the stage columns are not in the database yet.
    supabase.from("studies").select("*").eq("id", studyId).maybeSingle(),
    supabase
      .from("protocol_versions")
      .select("study_design")
      .eq("study_id", studyId)
      .in("status", ["draft", "registered"])
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!profile) redirect("/login");
  if (!study) notFound();
  // A data collection project (PR 25) has no stages: it opens on its questionnaires.
  if ((study as { kind?: string }).kind === "collection") redirect(`/studies/${studyId}/questionnaires`);

  const row = study as { id: string; stage?: string | null; pathway?: string | null; stage_settings?: unknown };
  const design = (version?.study_design as string | null | undefined) ?? null;
  const resolved = resolvePathway({ studyDesign: design, pathway: row.pathway, stageSettings: row.stage_settings });
  const pathwayId = resolved.pathway?.id ?? null;
  const stage = effectiveStage(row.stage ?? "project", resolved.stages);
  const index = resolved.stages.indexOf(stage);
  const next = nextStage(resolved.stages, stage);
  const canWrite = can(await roleOf(supabase, studyId), "write");
  const hasStageColumn = "stage" in (study as object);
  const switches = stageSwitches(resolved.pathway);
  const settings = cleanStageSettings(row.stage_settings);
  // "Move to a team" (optional, owner only): offered on a personal project when the owner has a paid seat on an active team with room.
  const s0 = study as { owner_id?: string; team_id?: string | null };
  const moveTargets = s0.owner_id === profile.id && !s0.team_id
    ? (((await createAdminClient().rpc("team_move_targets", { p_actor: profile.id })).data ?? []) as { id: string; name: string }[])
    : [];

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-3xl px-6 py-10">
        <StudyNav studyId={studyId} active="overview" />

        <section aria-labelledby="stage-heading" className="rounded-card border border-line bg-white p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-navy/55">
            Stage {index + 1} of {resolved.stages.length}
          </p>
          <h1 id="stage-heading" className="mt-1 text-xl font-semibold text-navy">{STAGE_LABEL[stage]}</h1>
          <p className="mt-2 text-sm text-navy/80">
            <span className="font-medium text-ink">Next: </span>
            {stageNextStep(stage, resolved.pathway)}
          </p>
          <Link href={stageHref(studyId, stage, pathwayId)} className="mt-3 inline-block text-sm font-medium text-cobalt hover:underline">
            Open {STAGE_LABEL[stage]}
          </Link>
          {canWrite && hasStageColumn && <StageControls studyId={studyId} stage={stage} stages={resolved.stages} next={next} />}
        </section>

        <section aria-labelledby="path-heading" className="mt-6">
          <h2 id="path-heading" className="text-sm font-semibold text-navy">
            {resolved.pathway ? `Path: ${resolved.pathway.label}` : "Path: all five stages until a design is chosen"}
          </h2>
          {design && <p className="mt-1 text-xs text-navy/60">Study design: {design}</p>}
          <ol className="mt-3 space-y-2">
            {resolved.stages.map((s, i) => {
              const done = i < index;
              const current = i === index;
              return (
                <li key={s}>
                  <Link
                    href={stageHref(studyId, s, pathwayId)}
                    aria-current={current ? "step" : undefined}
                    className={`flex items-center gap-3 rounded-control border px-3 py-2 hover:bg-surface ${current ? "border-cobalt bg-white" : "border-line"}`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        done ? "bg-surface-soft text-ink" : current ? "bg-cobalt text-white" : "border border-line text-navy/45"
                      }`}
                    >
                      {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm ${current ? "font-semibold text-teal-ink" : done ? "text-ink" : "text-navy/55"}`}>{STAGE_LABEL[s]}</span>
                      {stagePurpose(resolved.pathway, s) && <span className="block text-xs text-navy/55">{stagePurpose(resolved.pathway, s)}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-navy/55">{done ? "Done" : current ? "Now" : "Not started"}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
          {canWrite && hasStageColumn && resolved.pathway && (
            <StageSwitches
              studyId={studyId}
              protocol={switches.protocol ? { label: PROTOCOL_SWITCH_LABEL[resolved.pathway.id] ?? "Include a protocol", on: settings.protocol !== false } : null}
              recWarning={switches.recWarning ? { label: REC_SWITCH_LABEL, on: settings.recWarning !== false } : null}
            />
          )}
          {resolved.hiddenStages.length > 0 && (
            <p className="mt-2 text-xs text-navy/60">Switched off for this project: {resolved.hiddenStages.map((s) => STAGE_LABEL[s]).join(", ")}.</p>
          )}
          <Hint className="mt-3" label="About stages">
            <p>The study design decides which stages a project goes through. No stage is locked: you can open any of them at any time.</p>
            <p>Move the project on when a stage is finished. Work in every stage is kept, whichever stage the project is at.</p>
          </Hint>
        </section>
        {moveTargets.length > 0 && (
          <section aria-label="Team" className="mt-6">
            <MoveToTeam studyId={studyId} teams={moveTargets} />
            <Hint className="mt-1" label="About moving to a team">
              <p>A team project uses the Team plan&apos;s limits, and the team&apos;s shared credits pay for its AI requests. Nobody new can open it: you still choose who joins it.</p>
              <p>Editors and viewers need a paid seat on the team first. Reviewers can stay as they are.</p>
            </Hint>
          </section>
        )}
      </main>
    </div>
  );
}
