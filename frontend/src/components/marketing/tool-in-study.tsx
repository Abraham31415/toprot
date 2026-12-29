import Link from "next/link";
import type { ToolInStudy as Study } from "@/lib/tools/seo";
import { ScreenClip } from "./home/clip";
import { NumberedSteps } from "./numbered-steps";
import { StudyFit } from "./study-fit";

/**
 * Below a tool whose work goes on inside a project: what to do once it is finished, and where it fits in a study. The second part is the
 * one on the feature pages. Neither is printed, because people print the tool's result from the same page.
 */
export function ToolInStudy({ study: { after, place } }: { study: Study }) {
  return (
    <div className="print:hidden">
      <section id="after" aria-labelledby="after-title" className="mt-14">
        <h2 id="after-title" className="text-xl font-semibold text-navy">{after.title}</h2>
        <p className="type-body mt-2 max-w-3xl">{after.lead}</p>
        <div className="mt-2 grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-12">
          <NumberedSteps steps={after.steps} />
          <div className="min-w-0 lg:mt-6">
            <ScreenClip clip={after.clip} />
            <p className="type-caption mt-2">{after.clip.label} Recorded in the app with a fictional study.</p>
            <p className="type-support mt-6">
              {after.plans} <Link href="/pricing" className="rounded-sm font-medium text-primary underline underline-offset-2">Compare plans</Link>
            </p>
          </div>
        </div>
      </section>
      <section id="fits" aria-labelledby="fits-title" className="mt-14">
        <h2 id="fits-title" className="text-xl font-semibold text-navy">Where this fits in your study</h2>
        <p className="type-body mb-8 mt-2 max-w-3xl">{place.fits}</p>
        <StudyFit place={place} />
      </section>
    </div>
  );
}
