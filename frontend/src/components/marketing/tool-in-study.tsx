import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { Tone } from "@/components/ds/icons";
import type { ToolInStudy as Study } from "@/lib/tools/seo";
import { AfterTheQuestions, BuilderPanels } from "./features/questionnaire-builder";
import { ScreenClip } from "./home/clip";
import { StudyFit } from "./study-fit";

/**
 * Below a tool whose work goes on inside a project: what it does, what to do once it is finished, and where it fits in a study. The last
 * part is the one on the feature pages. None of it is printed, because people print the tool's result from the same page.
 */
export function ToolInStudy({ study: { does, after, place }, feature }: { study: Study; feature: { name: string; icon: LucideIcon; tone: Tone } }) {
  const steps = after.steps.map(({ link, ...s }) => ({ ...s, link: link && <Link href={link.href} className="mt-2 inline-block rounded-sm text-sm font-medium text-white underline underline-offset-2">{link.label}</Link> }));
  return (
    <div className="print:hidden">
      <section aria-label={`What ${feature.name} does`} className="mt-16 lg:mt-20"><BuilderPanels does={does} /></section>
      <section id="after" aria-labelledby="after-title" className="mt-20">
        <h2 id="after-title" className="type-section">{after.title}</h2>
        <p className="type-body mb-8 mt-2 max-w-3xl">{after.lead}</p>
        <AfterTheQuestions steps={steps} />
        <p className="type-support mt-4 max-w-3xl">{after.plans} <Link href="/pricing" className="rounded-sm font-medium text-primary underline underline-offset-2">Compare plans</Link></p>
        <h3 className="type-section mt-20 text-center">See it in the app</h3>
        <div className="mx-auto mt-8 max-w-[60rem]"><ScreenClip clip={after.clip} /></div>
        <p className="type-caption mt-3 text-center">Recorded in the app with a made-up study.</p>
      </section>
      <section id="fits" aria-labelledby="fits-title" className="mt-20">
        <h2 id="fits-title" className="type-section">Where this fits in your study</h2>
        <p className="type-body mb-8 mt-2 max-w-3xl">{place.fits}</p>
        <StudyFit place={place} feature={feature} />
      </section>
    </div>
  );
}
