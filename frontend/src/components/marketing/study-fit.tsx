import { ArrowDown, ArrowRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ds/button";
import { TONES, type Tone } from "@/components/ds/icons";
import { connectionsOn } from "@/lib/features/connections";
import { worksWithNow, type StudyPlace } from "@/lib/features/pages";
import { STAGE_PATHS, stageAround } from "@/lib/features/stages";
import { ProjectStages } from "./project-stages";

// A feature works inside a project, so the sign-up buttons on these pages start one: a new account opens on the form for its first project.
export const START = { label: "Start a free project", href: "/register" };

/** What reaches the feature, or what it passes on: the stage it comes from or goes to, and a short list. */
function Handoff({ label, name, items }: { label: string; name: string; items: string[] }) {
  return (
    <div className="min-w-0 rounded-card border border-line bg-surface p-5 shadow-card">
      <h3><span className="type-support block">{label}</span>{" "}<span className="type-card block">{name}</span></h3>
      <ul className="mt-3 divide-y divide-line">{items.map((t) => <li key={t} className="py-2.5 text-sm leading-snug text-ink-soft last:pb-0">{t}</li>)}</ul>
    </div>
  );
}

const Joint = (): ReactNode => (
  <>
    <ArrowRight className="hidden h-6 w-6 flex-none self-center text-ink-muted lg:block" aria-hidden="true" />
    <ArrowDown className="h-6 w-6 flex-none justify-self-center text-ink-muted lg:hidden" aria-hidden="true" />
  </>
);

/**
 * Where a feature fits in a study: the five stages with its own marked, what reaches it, what it passes on, the software it works with
 * and a button that starts a project. Each page gives it a heading of its own. Server only, because the software named depends on the
 * server's settings.
 */
export function StudyFit({ place, feature: { name, icon: Icon, tone } }: { place: StudyPlace; feature: { name: string; icon: LucideIcon; tone: Tone } }) {
  const { before, after } = place.stage === "every" ? {} : stageAround(place.stage), from = place.comesFrom ?? before?.name;
  return (
    <>
      <ProjectStages current={place.stage} lines={place.atStage} />
      <div className="mt-10 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_minmax(0,1fr)] lg:gap-5">
        {from && <><Handoff label={place.stage === "every" ? "Reads from" : "Starts from"} name={from} items={place.comesIn} /><Joint /></>}
        <div className="flex items-center justify-center gap-4 rounded-card bg-navy p-5 text-white lg:w-44 lg:flex-col lg:gap-3 lg:text-center">
          <span className={`flex h-12 w-12 flex-none items-center justify-center rounded-control bg-surface ${TONES[tone].ink}`}><Icon className="h-6 w-6" strokeWidth={1.9} aria-hidden="true" /></span>
          <p className="text-base font-semibold leading-snug">{name}</p>
        </div>
        <Joint />
        <Handoff label={place.stage === "every" ? "Gives back to" : after ? "Passes on to" : "Goes out to"} name={place.goesTo ?? after?.name ?? "Your journal"} items={place.goesOn} />
      </div>
      <h3 className="type-card mt-10">Works with your other software</h3>
      <ul className="mt-4 flex flex-wrap gap-px overflow-hidden rounded-card border border-line bg-line">
        {worksWithNow(place, connectionsOn()).map((w) => (
          <li key={w.name} className="grow basis-full bg-surface p-4 sm:basis-[45%] lg:basis-[30%]"><span className="block text-sm font-semibold text-ink">{w.name}</span>{" "}<span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{w.text}</span></li>
        ))}
      </ul>
      <div className="mt-8 flex flex-col items-start gap-x-6 gap-y-4 sm:flex-row sm:items-center">
        <ButtonLink href={START.href} className="flex-none">{START.label}</ButtonLink>
        <p className="type-support max-w-3xl text-pretty">{place.paths ?? STAGE_PATHS}</p>
      </div>
    </>
  );
}
