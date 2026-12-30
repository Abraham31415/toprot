import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container, Section, SectionHeader } from "@/components/ds/layout";
import { Accordion } from "@/components/ds/pricing";
import { LITERATURE } from "@/lib/features/literature";
import { OTHER_FEATURES } from "@/lib/features/pages";
import { LiteraturePanels } from "./features/literature";
import { ScreenClip } from "./home/clip";
import { StudyFit } from "./study-fit";
import { JsonLd } from "./ui";

/** Below the search on /literature, for visitors: what happens to a paper, the recording, the search's place in a study, and questions. */
export function AboutLiterature() {
  const { intro, does, watch, place, faqs, next } = LITERATURE;
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <Section tone="white" labelledBy="paper-title">
        <Container>
          <SectionHeader id="paper-title" title={intro.title} lead={intro.lead} />
          <LiteraturePanels does={does} />
        </Container>
      </Section>

      <Section labelledBy="watch-title">
        <Container>
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="watch-title" className="type-section">{watch.title}</h2>
            <p className="type-body mt-2 text-pretty">{watch.lead}</p>
          </div>
          <div className="mx-auto mt-8 max-w-[60rem]"><ScreenClip clip={watch.clip} /></div>
          <p className="type-caption mt-3 text-center">Recorded in the app with a made-up study.</p>
        </Container>
      </Section>

      <Section tone="soft" id="fits" labelledBy="fits-title">
        <Container>
          <SectionHeader id="fits-title" title="Where this fits in your study" lead={place.fits} />
          <StudyFit place={place} feature={OTHER_FEATURES.literature} />
        </Container>
      </Section>

      <Section labelledBy="faq-title">
        <Container className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <h2 id="faq-title" className="type-section">Questions people ask</h2>
          <Accordion items={faqs} />
        </Container>
      </Section>

      <Section tone="white" spacing="sm" labelledBy="next-title">
        <Container>
          <h2 id="next-title" className="type-card">Where to go next</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {next.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="group flex h-full items-start justify-between gap-4 rounded-card border border-line bg-surface p-5 shadow-card transition hover:border-accent-ocean/50">
                  <span><span className="type-card block">{n.title}</span><span className="type-support mt-1 block">{n.text}</span></span>
                  <ArrowRight className="mt-1 h-5 w-5 flex-none text-ink-muted transition group-hover:translate-x-0.5 group-hover:text-accent-ocean motion-reduce:transition-none" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </Section>
    </>
  );
}
