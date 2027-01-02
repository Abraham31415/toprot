import type { ReactNode } from "react";
import { Container } from "@/components/marketing/ui";

// The opening of a public search page, as on the Literature Explorer: a soft band, a large centred headline with its accent, one lead
// line and the search underneath. The search box itself is drawn by the page (SearchHeroBox), because each page searches differently.

export function SearchHero({ title, accent, lead, children }: { title: string; accent: string; lead: string; children: ReactNode }) {
  return (
    <section aria-labelledby="page-title" className="bg-[linear-gradient(to_bottom,var(--color-soft),var(--color-canvas)_70%)]">
      <Container className="pb-4 pt-9 sm:pt-12">
        <div className="mx-auto max-w-3xl text-center">
          <h1 id="page-title" className="type-hero">{title} <span className="text-primary sm:block">{accent}</span></h1>
          <p className="type-lead mx-auto mt-5 max-w-2xl">{lead}</p>
          <div className="mt-8">{children}</div>
        </div>
      </Container>
    </section>
  );
}

/** The large search box of a SearchHero: the field, then a line on what it searches beside the Search button. */
export const HERO_BOX = "rounded-[1.25rem] border border-line-strong bg-surface p-3 text-left shadow-raised transition focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15 sm:p-4";
export const HERO_INPUT = "block w-full min-w-0 bg-transparent px-2 py-1.5 text-lg leading-snug text-ink outline-none placeholder:text-ink-muted sm:text-xl [&::-webkit-search-cancel-button]:hidden";
export const HERO_BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-6 text-[15px] font-medium text-white transition hover:bg-primary-hover max-sm:w-full";
export const HERO_EXAMPLE = "min-h-11 rounded-full border border-line bg-surface px-4 py-2 text-sm leading-snug text-ink-soft shadow-card transition hover:border-primary/40 hover:text-primary";
