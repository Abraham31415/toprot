import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ds/button";
import { IconWrapper } from "@/components/ds/icons";
import { Container } from "@/components/ds/layout";
import { START } from "@/components/marketing/study-fit";
import type { FeaturePage } from "@/lib/features/pages";
import { PROJECT_STAGES, stageAround } from "@/lib/features/stages";

/**
 * The top of a feature page that opens with a box to type in, in place of the one the other features share: the headline over the box,
 * then the buttons and the first drawing. `accent` is the end of the headline, set in blue on a line of its own. `named` shows the
 * feature's name above the headline, for a page the menu does not mark by that name.
 */
export function BoxTop({ page, accent, named = false, box, children }: { page: FeaturePage; accent: string; named?: boolean; box: ReactNode; children: ReactNode }) {
  const start = page.h1.slice(0, page.h1.lastIndexOf(accent)).trimEnd();
  const place = page.stage === "every" ? "Works at every stage of a project" : `Stage ${stageAround(page.stage).stage.n} of ${PROJECT_STAGES.length} in a project`;
  return (
    <section aria-labelledby="page-title" className="bg-[linear-gradient(to_bottom,var(--color-soft),var(--color-canvas)_70%)]">
      <Container className="pb-4 pt-9 sm:pt-12">
        {/* Wider than the box, so a long headline still takes two lines on a laptop. */}
        <div className="mx-auto max-w-4xl text-center">
          {named && <p className="mb-4 flex items-center justify-center gap-2.5 text-[15px] font-semibold text-ink"><IconWrapper icon={page.icon} tone={page.tone} size="sm" className="!bg-surface" />{page.name}</p>}
          <h1 id="page-title" className="type-hero">{start} <span className="text-primary sm:block">{accent}</span></h1>
          <p className="type-lead mx-auto mt-5 max-w-2xl">{page.lead}</p>
          <div className="mx-auto mt-8 max-w-3xl">{box}</div>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href={START.href} variant="secondary">{START.label}</ButtonLink>
            <ButtonLink href="/pricing" variant="secondary">Compare plans</ButtonLink>
          </div>
          <p className="type-support mt-4">{place}: <a href="#fits" className="font-medium text-primary underline underline-offset-2">see how it connects</a></p>
        </div>
        <div className="mt-12 lg:mt-16">{children}</div>
      </Container>
    </section>
  );
}
