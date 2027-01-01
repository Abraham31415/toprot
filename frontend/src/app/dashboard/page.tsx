import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  ClipboardList,
  FlaskConical,
  History,
  Inbox,
  Library,
  PenLine,
  Sparkles,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";
import { getHeadroom } from "@/lib/ai";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { currentStage, MILESTONE_LABELS } from "@/lib/protocol/milestones";
import { computeCompletion } from "@/lib/protocol/completion";
import { STAGE_LABEL, effectiveStage, resolvePathway, stageNextStep, stagePosition } from "@/lib/protocol/pathways";
import { buildInitialSnapshot, sectionLabelFor } from "@/lib/protocol/quality";
import { cleanTitle, newProjectPath } from "@/lib/protocol/start-title";
import { stageHref } from "@/lib/protocol/stage-tabs";
import type { MilestoneRow } from "@/lib/protocol/milestones";
import type { ObjectiveRow, ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import { Card, Panel, ProjectCard, ResearchModuleCard } from "@/components/ds/card";
import { Hint } from "@/components/ds";
import { needsYou, recReminderOff } from "@/lib/dashboard/needs-you";
import { createCollectionProject } from "@/app/collections/actions";
import { NewProjectPanel } from "./new-study-form";

export const dynamic = "force-dynamic";

type MilestoneLite = Pick<MilestoneRow, "study_id" | "milestone_type" | "status" | "target_date" | "updated_at">;
type ObjectiveWithVersion = ObjectiveRow & { protocol_version_id: string };
type VariableWithVersion = VariableRow & { protocol_version_id: string };

/** "Stage 2 of 5: Full protocol builder" and its next step, or null while the stage columns are not in the database yet. */
function projectStage(study: { id: string; stage?: string | null; pathway?: string | null; stage_settings?: unknown }, design: string | null) {
  if (!study.stage) return null;
  const resolved = resolvePathway({ studyDesign: design, pathway: study.pathway, stageSettings: study.stage_settings });
  const stage = effectiveStage(study.stage, resolved.stages);
  const pos = stagePosition(resolved.stages, stage);
  return {
    stage,
    label: `Stage ${pos?.index ?? 1} of ${pos?.total ?? resolved.stages.length}: ${STAGE_LABEL[stage]}`,
    next: stageNextStep(stage, resolved.pathway),
    // The card opens the stage the project is at (the protocol builder, say), one tap instead of two through the overview.
    href: stageHref(study.id, stage, resolved.pathway?.id ?? null),
  };
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const credits = (mcr: number) => (mcr / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 });

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ design?: string | string[]; title?: string | string[] }> }) {
  // A design the Study Design Assistant sent back; the new project form checks it is in the design list. A title comes from the box on the
  // Protocol Builder's page. Both only fill the form: nothing is created until it is sent.
  const { design: designParam, title: titleParam } = await searchParams;
  const suggestedDesign = typeof designParam === "string" ? designParam : undefined;
  const suggestedTitle = cleanTitle(titleParam) || undefined;
  const profile = await getCurrentProfile();

  if (!profile) redirect("/login");
  if (!profile.role) redirect(suggestedTitle ? `/onboarding?next=${encodeURIComponent(newProjectPath(suggestedTitle))}` : "/onboarding");

  const supabase = await createClient();
  // Round one needs only the person: their projects, credits, trash and memberships.
  const [{ data: studies }, headroom, { data: trashed }, { data: memberships }] = await Promise.all([
    supabase
      .from("studies")
      // "*" so the dashboard still lists projects if the stage columns are not in the database yet.
      .select("*")
      .eq("owner_id", profile.id)
      .order("last_activity_at", { ascending: false }),
    getHeadroom(createAdminClient(), profile.id).catch(() => null),
    createAdminClient().rpc("study_trash_list", { p_actor: profile.id }),
    supabase.from("project_memberships").select("study_id, role").eq("user_id", profile.id),
  ]);

  const studyIds = studies?.map((s) => s.id) ?? [];
  const titleById = new Map((studies ?? []).map((s) => [s.id, s.title]));
  const sharedIds = ((memberships ?? []) as { study_id: string }[]).map((m) => m.study_id).filter((id) => !studyIds.includes(id));

  // Round two needs the project ids. Versions come back as a short list (no protocol text); the full row is read only for the latest one.
  const [{ data: milestones }, { data: versions }, { data: threads }, { data: forms }, { data: shared }] = await Promise.all([
    studyIds.length
      ? supabase.from("milestones").select("study_id, milestone_type, status, target_date, updated_at").in("study_id", studyIds)
      : Promise.resolve({ data: [] }),
    studyIds.length
      ? supabase
          .from("protocol_versions")
          .select("id, study_id, status, version_number, rec_approved_on")
          .in("study_id", studyIds)
          .in("status", ["draft", "registered"])
          .order("version_number", { ascending: false })
      : Promise.resolve({ data: [] }),
    studyIds.length ? supabase.from("review_threads").select("id, study_id, section").in("study_id", studyIds).eq("status", "open").limit(200) : Promise.resolve({ data: [] }),
    // Before a migration is pasted these tables may be missing; the list then leaves those items out.
    studyIds.length ? supabase.from("dc_forms").select("id, study_id, title").in("study_id", studyIds).eq("status", "open").limit(20) : Promise.resolve({ data: [] }),
    sharedIds.length ? supabase.from("studies").select("id, title, last_activity_at, kind").in("id", sharedIds).is("deleted_at", null).order("last_activity_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const roleOfShared = new Map(((memberships ?? []) as { study_id: string; role: string }[]).map((m) => [m.study_id, m.role]));
  const trashCount = Array.isArray(trashed) ? trashed.length : 0;
  type VersionLite = { id: string; study_id: string; status: string; version_number: number; rec_approved_on?: string | null };
  // Latest open version per study (rows arrive newest first).
  const latestIdByStudy = new Map<string, string>();
  for (const v of (versions ?? []) as VersionLite[]) if (!latestIdByStudy.has(v.study_id)) latestIdByStudy.set(v.study_id, v.id);
  const versionIds = [...latestIdByStudy.values()];
  const threadIds = ((threads ?? []) as { id: string }[]).map((t) => t.id);
  const formIds = ((forms ?? []) as { id: string }[]).map((f) => f.id);

  // Round three: comments, response counts and the latest versions with their objectives and variables, for the progress bars.
  const [{ data: comments }, responseCounts, { data: fullVersions }, { data: objectives }, { data: variables }] = await Promise.all([
    threadIds.length ? supabase.from("review_comments").select("thread_id, author_id, created_at").in("thread_id", threadIds).order("created_at", { ascending: false }).limit(1000) : Promise.resolve({ data: [] }),
    formResponseCounts(supabase, formIds),
    versionIds.length ? supabase.from("protocol_versions").select("*").in("id", versionIds) : Promise.resolve({ data: [] }),
    versionIds.length ? supabase.from("protocol_objectives").select("*").in("protocol_version_id", versionIds) : Promise.resolve({ data: [] }),
    versionIds.length ? supabase.from("protocol_variables").select("*").in("protocol_version_id", versionIds) : Promise.resolve({ data: [] }),
  ]);
  const versionByStudy = new Map<string, ProtocolVersionRow>();
  for (const v of (fullVersions ?? []) as ProtocolVersionRow[]) versionByStudy.set(v.study_id, v);

  const milestonesByStudy = new Map<string, MilestoneLite[]>();
  for (const m of (milestones ?? []) as MilestoneLite[]) {
    const list = milestonesByStudy.get(m.study_id) ?? [];
    list.push(m);
    milestonesByStudy.set(m.study_id, list);
  }

  const cards = (studies ?? []).map((study) => {
    const version = versionByStudy.get(study.id);
    const completion = version
      ? computeCompletion(
          buildInitialSnapshot(
            version,
            ((objectives ?? []) as ObjectiveWithVersion[]).filter((o) => o.protocol_version_id === version.id),
            ((variables ?? []) as VariableWithVersion[]).filter((v) => v.protocol_version_id === version.id),
            study.current_enrollment,
          ),
        )
      : null;
    const lifecycle = projectStage(study as { id: string; stage?: string | null; pathway?: string | null; stage_settings?: unknown }, version?.study_design ?? null);
    return {
      study,
      version,
      completion,
      lifecycle,
      stage: lifecycle?.label ?? currentStage(milestonesByStudy.get(study.id) ?? []) ?? "Not started",
    };
  });

  const now = new Date().toISOString().slice(0, 10);
  const upcoming = ((milestones ?? []) as MilestoneLite[])
    .filter((m) => m.status !== "complete" && m.target_date)
    .sort((a, b) => (a.target_date! < b.target_date! ? -1 : 1))
    .slice(0, 5);
  const recentMilestones = ((milestones ?? []) as MilestoneLite[])
    .filter((m) => m.status !== "pending")
    .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
    .slice(0, 4);

  const noRecReminder = new Set(
    (studies ?? [])
      .filter((st) => recReminderOff(st as { kind?: string; pathway?: string | null; stage_settings?: unknown }, versionByStudy.get(st.id)?.study_design))
      .map((st) => st.id as string),
  );
  const todo = needsYou({
    me: profile.id, today: now, titles: titleById as Map<string, string>,
    threads: (threads ?? []) as { id: string; study_id: string; section: string }[],
    comments: (comments ?? []) as { thread_id: string; author_id: string | null; created_at: string }[],
    milestones: (milestones ?? []) as MilestoneLite[],
    versions: (versions ?? []) as VersionLite[],
    forms: (forms ?? []) as { id: string; study_id: string; title: string }[],
    responses: responseCounts, noRecReminder,
  }).slice(0, 8);

  const firstName = profile.full_name.split(" ")[0];
  const isFree = headroom?.planKey === "free";
  const paidName = ({ pro: "ToProt Pro", advanced: "ToProt Advanced" }[headroom?.planKey ?? ""] ?? "Paid plan");
  const latestStudy = cards[0]?.study;
  const hasProjects = cards.length > 0;

  const quick = [
    { href: "/literature", title: "Literature Explorer", note: "Search scholarly sources", icon: BookOpen },
    { href: "/library", title: "PDF library", note: "Your papers, filed to projects", icon: Library },
    { href: "/data-studio", title: "Data Studio", note: "Datasets and analysis", icon: BarChart3 },
    { href: latestStudy ? `/studies/${latestStudy.id}/questionnaires` : "/data-studio", title: "Questionnaires", note: latestStudy ? "In your latest project" : "Build one without a project", icon: ClipboardList },
    { href: "/writing", title: "All writing", note: "Every document across your projects", icon: PenLine },
    { href: "/assistant", title: "AI assistant", note: "Uses AI credits", icon: Sparkles },
    { href: "/tools", title: "Research Toolkit", note: "Calculators and statistical tests", icon: Wrench },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="type-page">Your research workspace</h1>
          <p className="type-support mt-1.5 !text-ink-soft">
            <span className="inline-block max-w-[16rem] truncate align-bottom" title={firstName}>Welcome back, {firstName}.</span>{" "}
            {hasProjects ? "Continue your projects or start something new." : "Let us set up your first project."}
          </p>
          {headroom && (
            <Link
              href="/billing"
              aria-label={isFree ? "You are on the Free plan. Open billing to upgrade." : `You are on ${paidName}. Open billing.`}
              className={`mt-3 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${isFree ? "border-line bg-surface text-ink-soft hover:border-line-strong" : "border-success-line bg-success-bg text-success-ink hover:border-teal"}`}
            >
              {isFree ? "Free plan" : paidName}
              <span className="text-ink-muted">· {credits(headroom.availableMcr)} AI credits</span>
              {isFree && <span className="text-primary">Upgrade</span>}
            </Link>
          )}
          {trashCount > 0 && (
            <Link
              href="/dashboard/trash"
              aria-label={`Trash: ${trashCount} deleted project${trashCount === 1 ? "" : "s"} you can still restore`}
              className={`${headroom ? "ml-2 " : ""}mt-3 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-soft hover:border-line-strong`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Trash ({trashCount})
            </Link>
          )}
        </div>
        {hasProjects && <NewProjectPanel suggestedDesign={suggestedDesign} suggestedTitle={suggestedTitle} />}
      </header>

      {!hasProjects && (
        <section aria-labelledby="start-heading" className="mt-8">
          <Card padding="lg" className="sm:!p-8">
            <FlaskConical className="h-8 w-8 text-primary" aria-hidden="true" />
            <h2 id="start-heading" className="type-section mt-3">How would you like to start?</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-card border border-line p-4">
                <h3 className="font-medium text-ink">A research project</h3>
                <p className="type-support mt-1">Pick your study design to see its path, from protocol to manuscript.</p>
                <div className="mt-3"><NewProjectPanel first suggestedDesign={suggestedDesign} suggestedTitle={suggestedTitle} /></div>
              </div>
              <div className="rounded-card border border-line p-4">
                <h3 className="font-medium text-ink">A questionnaire or a dataset</h3>
                <p className="type-support mt-1">No protocol needed, for example a clinic survey or data you want to analyse.</p>
                <form action={createCollectionProject} className="mt-3 flex flex-wrap gap-2">
                  <input type="hidden" name="title" value="Data collection" />
                  <button name="start" value="questionnaires" className="inline-flex h-11 items-center gap-2 rounded-control border border-line-strong px-4 text-sm font-medium text-ink hover:border-primary"><ClipboardList className="h-4 w-4" aria-hidden="true" />Build a questionnaire</button>
                  <button name="start" value="data" className="inline-flex h-11 items-center gap-2 rounded-control border border-line-strong px-4 text-sm font-medium text-ink hover:border-primary"><BarChart3 className="h-4 w-4" aria-hidden="true" />Upload a dataset</button>
                </form>
              </div>
            </div>
            <Hint className="mt-4">
              <p>A research project goes through up to five stages: Research project, Full protocol builder, Research execution, Dissertation builder and Manuscript builder. Your study design decides which apply.</p>
              <p>A questionnaire or dataset on its own does not count toward your plan&apos;s research projects, and can later be moved into a research project.</p>
            </Hint>
          </Card>
        </section>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          {hasProjects && (
            <section aria-labelledby="projects-heading">
              <h2 id="projects-heading" className="type-section !text-xl">Your projects</h2>
              <div className="mt-3 grid gap-4">
                {cards.map(({ study, version, completion, stage, lifecycle }) => {
                  if ((study as { kind?: string }).kind === "collection") {
                    return (
                      <ProjectCard
                        key={study.id} title={study.title} href={`/studies/${study.id}/questionnaires`}
                        stage="Data collection project" updated={study.last_activity_at ? fmtDate(study.last_activity_at) : undefined}
                        links={[
                          { label: "Questionnaires", href: `/studies/${study.id}/questionnaires` },
                          { label: "Data Studio", href: `/studies/${study.id}/data` },
                          { label: "Documents", href: `/studies/${study.id}/documents` },
                        ]}
                      />
                    );
                  }
                  const open = completion?.sections.find((s) => !s.complete);
                  const nextStep = lifecycle && lifecycle.stage !== "protocol" ? lifecycle.next : version?.status === "registered"
                    ? "This protocol version is locked."
                    : open
                      ? `${sectionLabelFor(open.key, (version as { study_design?: string | null } | undefined)?.study_design)}: add ${open.missing[0]}.`
                      : completion
                        ? "All required protocol items are filled in."
                        : undefined;
                  return (
                    <ProjectCard
                      key={study.id}
                      title={study.title}
                      href={lifecycle?.href ?? `/studies/${study.id}`}
                      status={version ? { label: `${version.status === "registered" ? "Locked" : "Draft"} v${version.version_number}`, tone: version.status === "registered" ? "locked" : "draft" } : undefined}
                      progress={completion && (!lifecycle || lifecycle.stage === "protocol") ? {
                        value: completion.percent,
                        label: "Protocol",
                        detail: `${completion.percent}% complete`,
                        note: `${completion.filled} of ${completion.total} required items filled, ${completion.completeSections} of ${completion.sections.length} sections complete.`,
                      } : undefined}
                      stage={`${stage}${study.current_enrollment ? ` · enrollment ${study.current_enrollment}` : ""}`}
                      updated={study.last_activity_at ? fmtDate(study.last_activity_at) : undefined}
                      nextStep={nextStep}
                      links={[
                        { label: "Protocol", href: `/studies/${study.id}/protocol` },
                        { label: "References", href: `/studies/${study.id}/references` },
                        { label: "Writing", href: `/studies/${study.id}/writing` },
                        { label: "Documents", href: `/studies/${study.id}/documents` },
                      ]}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {(shared ?? []).length > 0 && (
            <section aria-labelledby="shared-heading">
              <h2 id="shared-heading" className="type-section flex items-center gap-2 !text-xl"><Users className="h-5 w-5 text-ink-soft" aria-hidden="true" />Shared with you</h2>
              <ul className="mt-3 divide-y divide-line rounded-card border border-line bg-surface">
                {((shared ?? []) as { id: string; title: string; last_activity_at: string | null }[]).map((st) => (
                  <li key={st.id}>
                    <Link href={`/studies/${st.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-hover">
                      <span className="min-w-0 break-words text-sm font-medium text-ink">{st.title}</span>
                      <span className="flex items-center gap-2 text-xs text-ink-soft">
                        <span className="rounded-full border border-line px-2 py-0.5 capitalize">{roleOfShared.get(st.id) ?? "member"}</span>
                        {st.last_activity_at && fmtDate(st.last_activity_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside aria-label="What needs you and quick access" className="min-w-0 space-y-6">
          {hasProjects && (
            <Panel title="Needs you" icon={Inbox}>
              {todo.length ? (
                <ul className="space-y-3 text-sm">
                  {todo.map((t) => (
                    <li key={t.key}>
                      <Link href={t.href} className="block rounded-control hover:bg-hover">
                        <span className={`font-medium ${t.tone === "urgent" ? "text-danger-ink" : "text-ink"}`}>{t.title}</span>
                        <span className="type-caption block break-words">{t.detail}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-support">Nothing is waiting on you.</p>
              )}
            </Panel>
          )}

          <Panel title="Quick access" icon={Wrench}>
            <ul className="space-y-2">
              {quick.map((q) => (
                <li key={q.title}><ResearchModuleCard icon={q.icon} title={q.title} description={q.note} href={q.href} /></li>
              ))}
            </ul>
          </Panel>

          {hasProjects && (
            <Panel title="Upcoming milestones" icon={CalendarClock}>
              {upcoming.length ? (
                <ul className="space-y-3 text-sm">
                  {upcoming.map((m) => (
                    <li key={`${m.study_id}-${m.milestone_type}`} className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-medium text-ink">{MILESTONE_LABELS[m.milestone_type]}</span>
                        <span className="type-caption block break-words">{titleById.get(m.study_id)}</span>
                      </span>
                      <span className={`shrink-0 text-xs ${m.target_date! < now ? "font-medium text-danger-ink" : "text-ink-muted"}`}>
                        {m.target_date! < now ? "Overdue " : ""}
                        {fmtDate(m.target_date!)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-support">No dated milestones. Set target dates on a project&apos;s milestones page.</p>
              )}
            </Panel>
          )}

          {hasProjects && (
            <Panel title="Recent activity" icon={History}>
              {recentMilestones.length ? (
                <ul className="space-y-3 text-sm">
                  {recentMilestones.map((m) => (
                    <li key={`${m.study_id}-${m.milestone_type}`} className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-medium text-ink">{MILESTONE_LABELS[m.milestone_type]}</span>{" "}
                        <span className="text-ink-soft">{m.status === "complete" ? "completed" : "in progress"}</span>
                        <span className="type-caption block break-words">{titleById.get(m.study_id)}</span>
                      </span>
                      <span className="type-caption shrink-0">{fmtDate(m.updated_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-support">Nothing yet. Milestone updates will show up here.</p>
              )}
            </Panel>
          )}
        </aside>
      </div>
    </main>
  );
}

/** Responses (not voided) per open form, in one query. Before 20270226090000 the counting function is missing: then one count per form, as before. */
async function formResponseCounts(supabase: Awaited<ReturnType<typeof createClient>>, formIds: string[]): Promise<Map<string, number>> {
  if (!formIds.length) return new Map();
  const { data, error } = await supabase.rpc("dc_form_response_counts", { p_forms: formIds });
  if (!error && Array.isArray(data)) {
    const counts = new Map(formIds.map((id) => [id, 0]));
    for (const r of data as { form_id: string; responses: number | string }[]) counts.set(r.form_id, Number(r.responses) || 0);
    return counts;
  }
  return new Map(await Promise.all(formIds.map(async (id) => [id, (await supabase.from("dc_responses").select("id", { count: "exact", head: true }).eq("form_id", id).neq("status", "void")).count ?? 0] as const)));
}
