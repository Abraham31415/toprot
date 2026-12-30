import Link from "next/link";
import { NavigationDropdown, type NavItem } from "@/components/ds/nav";
import { createClient } from "@/lib/supabase/server";
import { STAGE_LABEL, effectiveStage, resolvePathway, stagePosition, stagePurpose } from "@/lib/protocol/pathways";
import { TAB_LABEL, shownStage, stageHref, stageTabHref, stageTabs, tabHref, toolTabs, type TabSlug } from "@/lib/protocol/stage-tabs";
import { recNotice, type RecState } from "@/lib/protocol/rec";

// The project's navigation, grouped into the five stages of a study (Research Project, Full protocol builder, Research execution,
// Dissertation builder, Manuscript builder). Only the stages of the project's pathway are shown, worked out from its study design.
// The stage bar is a dropdown on a phone and a stepper on wider screens; under it is the tab row of the current stage and a Tools
// button for References and Discussion. Every tab keeps its old URL. No stage is ever locked: stages after the project's stage
// (studies.stage) are only drawn lighter and marked not started.

/** The design of the project's working protocol version (the newest draft or registered one) and its stored stage. */
async function projectInfo(studyId: string): Promise<{ studyDesign: string | null; storedStage: string | null; pathway: string | null; stageSettings: unknown; recState: RecState; kind: string }> {
  const supabase = await createClient();
  const [{ data: version }, { data: study }, registered] = await Promise.all([
    supabase
      .from("protocol_versions")
      .select("study_design, status, version_number")
      .eq("study_id", studyId)
      .in("status", ["draft", "registered"])
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // "*" so the page still opens if the stage columns are not in the database yet.
    supabase.from("studies").select("*").eq("id", studyId).maybeSingle(),
    // The locked version's REC mark (PR 16). An error (the column not in the database yet) means unknown, so no warning shows.
    supabase.from("protocol_versions").select("rec_approved_on").eq("study_id", studyId).eq("status", "registered").maybeSingle(),
  ]);
  const recState: RecState = registered.error
    ? null
    : !registered.data?.rec_approved_on
      ? "not_approved"
      : version?.status === "draft" ? "amendment_pending" : "approved";
  const row = (study ?? {}) as { stage?: string | null; pathway?: string | null; stage_settings?: unknown; kind?: string };
  return {
    studyDesign: (version?.study_design as string | null | undefined) ?? null,
    storedStage: row.stage ?? null,
    pathway: row.pathway ?? null,
    stageSettings: row.stage_settings,
    recState,
    kind: row.kind ?? "study",
  };
}

/** stage: the stage named in the page's address (?stage=manuscript), for a tab that sits in two stages. */
export async function StudyNav({ studyId, active, stage }: { studyId: string; active: TabSlug; stage?: string | null }) {
  const { kind, ...info } = await projectInfo(studyId);
  if (kind === "collection") return <CollectionNav studyId={studyId} active={active} />;
  return <StageNavView studyId={studyId} active={active} stage={stage} {...info} />;
}

/** A data collection project's navigation (PR 25): no stages, only its questionnaires and Data Studio, and the tools. */
export function CollectionNav({ studyId, active }: { studyId: string; active: TabSlug }) {
  const tabs: TabSlug[] = ["questionnaires", "data"];
  const tools: NavItem[] = toolTabs().filter((t) => t.slug !== "references").map((t) => ({ href: tabHref(studyId, t.slug), label: t.label, current: t.slug === active }));
  return (
    <div className="mb-6">
      <p className="text-xs font-medium uppercase tracking-wide text-navy/55">Data collection project</p>
      <div className="mt-2 flex items-end gap-2 border-b border-line">
        <nav aria-label="Data collection tabs" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {tabs.map((slug) => (
            <Link key={slug} href={tabHref(studyId, slug)} aria-current={active === slug ? "page" : undefined}
              className={`whitespace-nowrap px-3 py-2 text-sm font-medium ${active === slug ? "border-b-2 border-cobalt text-teal-ink" : "text-navy/65 hover:text-navy"}`}>
              {TAB_LABEL[slug]}
            </Link>
          ))}
        </nav>
        <div className="shrink-0 pb-1"><NavigationDropdown label="Tools" items={tools} /></div>
      </div>
    </div>
  );
}

/** The navigation itself. Kept apart from the lookup so it can be rendered in tests. */
export function StageNavView({ studyId, active, stage = null, studyDesign, storedStage = null, pathway = null, stageSettings, recState = null }: {
  studyId: string;
  active: TabSlug;
  /** The stage named in the page's address, used when it holds the tab (Writing is in both the Dissertation and Manuscript builders). */
  stage?: string | null;
  studyDesign: string | null;
  /** studies.stage: where the project is. Stages after it are drawn lighter and marked not started. */
  storedStage?: string | null;
  pathway?: string | null;
  stageSettings?: unknown;
  /** The REC approval of the locked protocol, for Research execution's gentle warning (PR 16). Null when unknown. */
  recState?: RecState;
}) {
  const resolved = resolvePathway({ studyDesign, pathway, stageSettings });
  const pathwayId = resolved.pathway?.id ?? null;
  const { stages } = resolved;
  const { stage: current, onPath } = shownStage(active, stage, stages, pathwayId);
  const position = stagePosition(stages, current);
  // Before the stage column exists, the stage being viewed stands in for the project's stage.
  const reached = stages.indexOf(storedStage ? effectiveStage(storedStage, stages) : current);
  const reachedIndex = reached < 0 ? stages.length : reached;
  const purpose = (s: (typeof stages)[number]) => stagePurpose(resolved.pathway, s);

  const stageItems: NavItem[] = stages.map((s, i) => ({
    href: stageHref(studyId, s, pathwayId),
    label: `${i + 1}. ${STAGE_LABEL[s]}`,
    hint: [purpose(s), i > reachedIndex ? "Not started" : null].filter(Boolean).join(" · ") || undefined,
    current: s === current,
    muted: i > reachedIndex,
  }));
  const phoneLabel = position ? `Stage ${position.index} of ${position.total}: ${purpose(current) ?? STAGE_LABEL[current]}` : STAGE_LABEL[current];
  const notice = current === "execution" && resolved.recWarning ? recNotice(recState) : null;
  const tools: NavItem[] = toolTabs().map((t) => ({ href: tabHref(studyId, t.slug), label: t.label, current: t.slug === active }));

  return (
    <div className="mb-6">
      <nav aria-label="Project stages">
        <div className="md:hidden">
          <NavigationDropdown label={phoneLabel} items={stageItems} align="left" />
        </div>
        <ol className="hidden items-start gap-2 md:flex">
          {stages.map((s, i) => {
            const isCurrent = s === current;
            const later = i > reachedIndex;
            return (
              // Each stage goes by its own width: the number stands above the name until the longest word fits beside it. Side by side in a
              // narrow bar (a narrow page, or the side menu open), "Dissertation" ran into the next number.
              <li key={s} className="@container flex min-w-0 flex-1">
                <Link
                  href={stageHref(studyId, s, pathwayId)}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`group flex min-w-0 flex-1 flex-col items-start gap-1 rounded-control px-2 py-1.5 hover:bg-surface @[8.5rem]:flex-row @[8.5rem]:gap-2 ${
                    later ? "text-navy/45" : "text-navy/80"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      isCurrent ? "bg-cobalt text-white" : later ? "border border-line" : "bg-surface-soft text-ink"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-sm leading-tight ${isCurrent ? "font-semibold text-teal-ink" : "font-medium group-hover:text-navy"}`}>
                      {STAGE_LABEL[s]}
                    </span>
                    {(purpose(s) || later) && (
                      <span className="block text-xs text-navy/55">{[purpose(s), later ? "Not started" : null].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
        {!onPath && <p className="mt-2 text-xs text-navy/60">This page is not on this project&apos;s path for its study design. It still works.</p>}
      </nav>
      <div className="mt-3 flex items-end gap-2 border-b border-line">
        <nav aria-label={`${STAGE_LABEL[current]} tabs`} className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {stageTabs(current, pathwayId).map((tab) => (
            <Link
              key={tab.slug}
              href={stageTabHref(studyId, tab.slug, current, pathwayId)}
              aria-current={active === tab.slug ? "page" : undefined}
              className={`whitespace-nowrap px-3 py-2 text-sm font-medium ${
                active === tab.slug ? "border-b-2 border-cobalt text-teal-ink" : "text-navy/65 hover:text-navy"
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
        <div className="shrink-0 pb-1">
          <NavigationDropdown label="Tools" items={tools} />
        </div>
      </div>
      {notice && (
        <p role="note" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {notice}{" "}
          <Link href={tabHref(studyId, "protocol")} className="font-medium underline">Open the protocol</Link>
        </p>
      )}
    </div>
  );
}
