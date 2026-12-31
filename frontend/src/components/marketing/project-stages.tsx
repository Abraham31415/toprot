import Link from "next/link";
import { featureHref } from "@/lib/features/pages";
import { PROJECT_STAGES } from "@/lib/features/stages";
import type { StageId } from "@/lib/protocol/pathways";

/**
 * The five stages of a project in order, with the one this page belongs to marked. A stage with a public page of its own links to it.
 * For a feature that works at every stage none is marked, and each says what the feature does there. A list down the page on phones and tablets, a row on wide screens.
 */
export function ProjectStages({ current, lines }: { current: StageId | "every"; lines?: Record<StageId, string> }) {
  return (
    <ol className="lg:grid lg:grid-cols-5 lg:gap-x-5">
      {PROJECT_STAGES.map((s, i) => {
        const here = s.id === current;
        return (
          <li key={s.id} aria-current={here ? "step" : undefined} className="relative flex gap-4 pb-5 last:pb-0 lg:block lg:pb-0">
            {i < PROJECT_STAGES.length - 1 && (
              <span aria-hidden="true" className="absolute bottom-1 left-4 top-9 w-px bg-line-strong lg:-right-4 lg:bottom-auto lg:left-10 lg:top-4 lg:h-px lg:w-auto" />
            )}
            <span aria-hidden="true" className={`flex h-8 w-8 flex-none items-center justify-center rounded-full text-sm font-semibold ${here || current === "every" ? "bg-primary text-white" : "border border-line-strong bg-surface text-ink-soft"}`}>{s.n}</span>
            <div className="min-w-0">
            <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 lg:pt-3">
              {s.slug && !here ? <Link href={featureHref(s.slug)} className="type-card rounded-sm !text-primary hover:underline">{s.name}</Link> : <span className="type-card">{s.name}</span>}
              {here && <span className="flex-none rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-white">You are here</span>}
            </p>
            {lines && <p className="type-support mt-1 text-pretty">{lines[s.id]}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
