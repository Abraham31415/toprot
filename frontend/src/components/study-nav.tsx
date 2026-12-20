import Link from "next/link";
import { NavigationDropdown, type NavItem } from "@/components/ds/nav";
import { createClient } from "@/lib/supabase/server";
import { STAGE_LABEL, resolvePathway, stagePosition, stagePurpose } from "@/lib/protocol/pathways";
import { stageHref, stageOfTab, stageTabs, toolTabs, type TabSlug } from "@/lib/protocol/stage-tabs";

// The project's navigation, grouped into the five stages of a study (Research Project, Full protocol builder, Research execution,
// Dissertation builder, Manuscript builder). Only the stages of the project's pathway are shown, worked out from its study design.
// The stage bar is a dropdown on a phone and a stepper on wider screens; under it is the tab row of the current stage and a Tools
// button for References and Discussion. Every tab keeps its old URL. No stage is ever locked: stages after the one shown are only
// drawn lighter.

/** The design of the project's working protocol version (the newest draft or registered one), or null. */
async function studyDesignOf(studyId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("protocol_versions")
    .select("study_design")
    .eq("study_id", studyId)
    .in("status", ["draft", "registered"])
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.study_design as string | null | undefined) ?? null;
}

export async function StudyNav({ studyId, active }: { studyId: string; active: TabSlug }) {
  return <StageNavView studyId={studyId} active={active} studyDesign={await studyDesignOf(studyId)} />;
}

/** The navigation itself, from the project's design. Kept apart from the lookup so it can be rendered in tests. */
export function StageNavView({ studyId, active, studyDesign }: { studyId: string; active: TabSlug; studyDesign: string | null }) {
  const resolved = resolvePathway({ studyDesign });
  const pathwayId = resolved.pathway?.id ?? null;
  const { stages } = resolved;
  const { stage: current, onPath } = stageOfTab(active, stages, pathwayId);
  const position = stagePosition(stages, current);
  const currentIndex = stages.indexOf(current);
  const purpose = (s: (typeof stages)[number]) => stagePurpose(resolved.pathway, s);

  const stageItems: NavItem[] = stages.map((s, i) => ({
    href: stageHref(studyId, s, pathwayId),
    label: `${i + 1}. ${STAGE_LABEL[s]}`,
    hint: purpose(s) ?? undefined,
    current: s === current,
    muted: currentIndex >= 0 && i > currentIndex,
  }));
  const phoneLabel = position ? `Stage ${position.index} of ${position.total}: ${purpose(current) ?? STAGE_LABEL[current]}` : STAGE_LABEL[current];
  const tools: NavItem[] = toolTabs().map((t) => ({ href: `/studies/${studyId}/${t.slug}`, label: t.label, current: t.slug === active }));

  return (
    <div className="mb-6">
      <nav aria-label="Project stages">
        <div className="md:hidden">
          <NavigationDropdown label={phoneLabel} items={stageItems} align="left" />
        </div>
        <ol className="hidden items-start gap-2 md:flex">
          {stages.map((s, i) => {
            const isCurrent = s === current;
            const later = currentIndex >= 0 && i > currentIndex;
            return (
              <li key={s} className="flex min-w-0 flex-1">
                <Link
                  href={stageHref(studyId, s, pathwayId)}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`group flex min-w-0 flex-1 items-start gap-2 rounded-control px-2 py-1.5 hover:bg-surface ${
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
                    {purpose(s) && <span className="block text-xs text-navy/55">{purpose(s)}</span>}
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
              href={`/studies/${studyId}/${tab.slug}`}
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
    </div>
  );
}
