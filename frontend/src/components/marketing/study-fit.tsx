import { ArrowRightFromLine, ArrowRightToLine, Cable, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { connectionsOn } from "@/lib/features/connections";
import { worksWithNow, type StudyPlace } from "@/lib/features/pages";
import { STAGE_PATHS, stageAround } from "@/lib/features/stages";
import { ProjectStages } from "./project-stages";

// A feature works inside a project, so the sign-up buttons on these pages start one: a new account opens on the form for its first project.
export const START = { label: "Start a free project", href: "/register" };

/** One side of a hand-off, or what the feature works with: a small label, a name and a list. */
function Handoff({ icon: Icon, label, name, marked = true, children }: { icon: LucideIcon; label: string; name: string; marked?: boolean; children: ReactNode }) {
  return (
    <Card>
      <h3 className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 flex-none text-primary" strokeWidth={1.9} aria-hidden="true" />
        <span>
          <span className="type-support block">{label}</span>{" "}
          <span className="type-card block">{name}</span>
        </span>
      </h3>
      <ul className={`mt-4 space-y-3 sm:pl-8 ${marked ? "list-disc pl-5 marker:text-ink-muted" : ""}`}>{children}</ul>
    </Card>
  );
}

/**
 * Where a feature fits in a study: the five stages with its own marked, what reaches it, what it passes on, the software it works with
 * and a button that starts a project. Each page gives it a heading of its own. Server only, because the software named depends on the
 * server's settings.
 */
export function StudyFit({ place }: { place: StudyPlace }) {
  const { before, after } = stageAround(place.stage);
  return (
    <>
      <ProjectStages current={place.stage} />
      <div className="mt-10 grid gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          {before && (
            <Handoff icon={ArrowRightToLine} label="Starts from" name={before.name}>
              {place.comesIn.map((t) => <li key={t} className="type-body">{t}</li>)}
            </Handoff>
          )}
          <Handoff icon={ArrowRightFromLine} label={after ? "Passes on to" : "Goes out to"} name={place.goesTo ?? after?.name ?? "Your journal"}>
            {place.goesOn.map((t) => <li key={t} className="type-body">{t}</li>)}
          </Handoff>
        </div>
        <Handoff icon={Cable} label="Works with" name="Your other software and files" marked={false}>
          {worksWithNow(place, connectionsOn()).map((w) => (
            <li key={w.name} className="type-body"><span className="block font-medium text-ink">{w.name}</span>{" "}{w.text}</li>
          ))}
        </Handoff>
      </div>
      <div className="mt-8 flex flex-col items-start gap-x-6 gap-y-4 sm:flex-row sm:items-center">
        <ButtonLink href={START.href} className="flex-none">{START.label}</ButtonLink>
        <p className="type-support max-w-3xl text-pretty">{place.paths ?? STAGE_PATHS}</p>
      </div>
    </>
  );
}
