import Link from "next/link";
import { ArrowDown, ArrowRight, BadgeCheck, BookMarked, BrainCircuit, Check, Copy, FileText, FlaskConical, Info, Library, Newspaper, Search, Sparkles, X, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { ButtonLink } from "@/components/ds/button";
import { Container } from "@/components/ds/layout";
import { START } from "@/components/marketing/study-fit";
import { TASK_EXAMPLES } from "@/lib/assistant/tasks";
import { demoAnswer, demoProtocolReview, demoRedaction, LIT_STEPS, PAPERS, QUESTION, TASK_COUNT, TASK_GROUPS, WRONG } from "@/lib/features/demo/assistant";
import { DEMO_TITLE } from "@/lib/features/demo/study";
import type { FeaturePage } from "@/lib/features/pages";
import type { VerifiedBlock, VerifiedSource } from "@/lib/assistant/answer";
import { AskBox } from "./ask-box";
import { DarkBand, Panel, PanelGrid, Paper, Sheet, Stage, Tag, Visual } from "./kit";

// The AI Research Assistant page's visuals. The answers are examples, and each one is called that where it is shown. The papers and the
// words quoted from them are real, and the app's own checks decide what stays (lib/features/demo/assistant.ts).

const paperOf = (s: VerifiedSource) => PAPERS.find((p) => p.id === s.id)!;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const DATABASES = ["PubMed", "Europe PMC", "OpenAlex"];
const list = (names: string[]) => `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// --- Under the headline: a question, and each statement beside the words it rests on -------------------------------------------------------

/** The words read in a paper, with the quoted ones marked. */
function Abstract({ text, quote }: { text: string; quote: string }) {
  const at = text.indexOf(quote);
  return <>{text.slice(0, at)}<mark className="rounded-sm bg-gold/25 px-0.5 text-ink [box-decoration-break:clone]">{quote}</mark>{text.slice(at + quote.length)}</>;
}

const Asked = () => (
  <div className="flex items-center gap-2.5 rounded-card border border-line bg-surface p-2.5 shadow-raised sm:p-3">
    <Search className="ml-1.5 h-5 w-5 flex-none text-ink-muted" />
    <span className="min-w-0 flex-1 text-[15px] leading-snug sm:text-base">{QUESTION}</span>
    <span className="flex-none rounded-control bg-primary px-4 py-2.5 text-sm font-medium text-white max-sm:hidden">Search and answer</span>
  </div>
);

function Statement({ block, className = "" }: { block: VerifiedBlock; className?: string }) {
  return (
    <div className={`rounded-card border border-line bg-surface p-4 shadow-card sm:p-5 ${className}`}>
      <p className="text-[15px] font-semibold leading-snug">{block.heading}</p>
      <p className="mt-1.5 text-[15px] leading-relaxed text-ink-soft">{block.text}</p>
    </div>
  );
}

function Source({ source, className = "" }: { source: VerifiedSource; className?: string }) {
  const p = paperOf(source);
  return (
    <div className={`rounded-card border border-line bg-canvas p-4 shadow-card sm:p-5 ${className}`}>
      <p className="flex items-start gap-2 text-[13px] font-semibold leading-snug"><BadgeCheck className="mt-px h-4 w-4 flex-none text-success-ink" />{p.label}, {p.journal}</p>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted"><Abstract text={p.abstract} quote={source.quote!} /></p>
    </div>
  );
}

const spoken = (b: VerifiedBlock) => `${b.heading}: ${b.text} It quotes ${paperOf(b.sources[0]).label}: "${b.sources[0].quote}".`;
const Summary = ({ dark = false }: { dark?: boolean }) => (
  <div className={dark ? "text-white" : ""}>
    <p className={`flex items-center gap-1.5 text-[13px] font-semibold ${dark ? "text-white/70" : "text-primary"}`}><Sparkles className="h-3.5 w-3.5" />Example answer</p>
    <p className={`mt-1.5 text-balance font-semibold leading-snug ${dark ? "text-xl sm:text-2xl" : "text-base"}`}>{demoAnswer().summary}</p>
  </div>
);

/** The top of the page, in place of the one the other features share: the headline over a box that takes a real question. No trail: the menu marks this page. */
export function AssistantTop({ page }: { page: FeaturePage }) {
  const at = page.h1.indexOf(" that ");
  return (
    <section aria-labelledby="page-title" className="bg-[linear-gradient(to_bottom,var(--color-soft),var(--color-canvas)_70%)]">
      <Container className="pb-4 pt-9 sm:pt-12">
        <div className="mx-auto max-w-3xl text-center">
          <h1 id="page-title" className="type-hero">{page.h1.slice(0, at)} <span className="text-primary sm:block">{page.h1.slice(at + 1)}</span></h1>
          <p className="type-lead mx-auto mt-5 max-w-2xl">{page.lead}</p>
          <div className="mt-8"><AskBox databases={list(DATABASES)} examples={TASK_EXAMPLES.ask_literature} note="Your first question is free with an account." /></div>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href={START.href} variant="secondary">{START.label}</ButtonLink>
            <ButtonLink href="/pricing" variant="secondary">Compare plans</ButtonLink>
          </div>
          <p className="type-support mt-4">Works at every stage of a project: <a href="#fits" className="font-medium text-primary underline underline-offset-2">see how it connects</a></p>
        </div>
        <div className="mt-12 lg:mt-16"><AssistantHero /></div>
      </Container>
    </section>
  );
}

export function AssistantHero() {
  const { blocks, summary } = demoAnswer();
  return (
    <Stage>
      <Visual label={`A question to the literature: "${QUESTION}" An example answer: ${summary} Beside each statement are the words of the abstract it rests on. ${blocks.map(spoken).join(" ")}`}>
        <p className="flex items-start gap-2.5 text-[15px] leading-snug text-white/80 sm:text-base"><Search className="mt-0.5 h-4 w-4 flex-none" />{QUESTION}</p>
        <div className="mb-6 mt-5 max-w-3xl sm:mb-8"><Summary dark /></div>
        <div className="grid gap-y-3 lg:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1.25fr)] lg:gap-y-5">
          {blocks.map((b) => (
            <Fragment key={b.heading}>
              <Statement block={b} className="lg:self-center" />
              <span className="flex items-center justify-center text-white/60"><ArrowRight className="h-5 w-5 max-lg:hidden" /><ArrowDown className="h-5 w-5 lg:hidden" /></span>
              <Source source={b.sources[0]} className="max-lg:mb-4 max-lg:last:mb-0" />
            </Fragment>
          ))}
        </div>
      </Visual>
    </Stage>
  );
}

/** For the main Features page: the same question and the first statement, with the words under it. */
export function AnswerGlance() {
  const [first] = demoAnswer().blocks;
  return (
    <Visual label={`A question to the literature: "${QUESTION}" An example answer, with the words of the abstract it rests on. ${spoken(first)}`}>
      <Asked />
      <span className="mx-auto block h-5 w-0 border-l-2 border-primary/30" />
      <Sheet className="p-4 sm:p-5">
        <Summary />
        <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{first.text}</p>
        <Source source={first.sources[0]} className="mt-4 !shadow-none" />
      </Sheet>
    </Visual>
  );
}

// --- The panels --------------------------------------------------------------------------------------------------------------------------

const Tick = ({ className = "bg-success-ink" }: { className?: string }) => <span className={`flex h-[1.125rem] w-[1.125rem] flex-none items-center justify-center rounded-full text-white ${className}`}><Check className="h-3 w-3" strokeWidth={3.5} /></span>;

function FindsPapers() {
  return (
    <Visual label={`The question goes to ${DATABASES.join(", ")}. The page names each step: ${LIT_STEPS.join(", ").toLowerCase()}. Then the ${PAPERS.length} papers it cites can be saved to a project, and added to the evidence table.`}>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {DATABASES.map((d) => <p key={d} className="flex min-h-12 items-center justify-center rounded-control border border-line bg-surface px-2 text-center text-[13px] font-semibold leading-tight shadow-card sm:text-[15px]">{d}</p>)}
      </div>
      <span className="mx-auto block h-6 w-0 border-l-2 border-primary/30" />
      <Sheet className="px-4 py-3 sm:px-5">
        {LIT_STEPS.map((s) => <p key={s} className="flex items-center gap-3 py-1.5 text-[15px] font-medium leading-snug"><Tick />{s}</p>)}
      </Sheet>
      <span className="mx-auto block h-6 w-0 border-l-2 border-primary/30" />
      <Sheet className="p-4 sm:px-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 grow basis-52"><p className="text-xs font-medium">Project</p><p className="mt-1 truncate rounded-control border border-line-strong px-3 py-2 text-[13px] text-ink-soft">{DEMO_TITLE}</p></div>
          <span className="flex-none rounded-control bg-primary px-4 py-2.5 text-[13px] font-medium text-white">Save {plural(PAPERS.length, "paper")}</span>
        </div>
        <p className="mt-3 flex items-center gap-2.5 text-[13px]"><span className="flex h-4 w-4 flex-none items-center justify-center rounded-[4px] bg-primary text-white"><Check className="h-3 w-3" strokeWidth={3.5} /></span>Also add to the evidence table</p>
      </Sheet>
    </Visual>
  );
}

function ChecksStatements() {
  const left = `Left out ${plural(demoAnswer().droppedBlocks!, "statement")} that could not be confirmed in the papers.`;
  const row = (ok: boolean, name: string, text: string) => (
    <p className="flex items-center gap-3 border-t border-line px-4 py-3 text-[13px] sm:px-5">
      {ok ? <Tick /> : <span className="flex h-[1.125rem] w-[1.125rem] flex-none items-center justify-center rounded-full bg-danger-ink text-white"><X className="h-3 w-3" strokeWidth={3.5} /></span>}
      <span className="min-w-0"><span className="font-semibold">{name}</span> <span className="text-ink-soft">{text}</span></span>
    </p>
  );
  return (
    <Visual label={`An example of a statement that fails: "${WRONG}" Its quote is in the paper, but the figure 33% is not. The AI gets one chance to correct it. If it still fails, the answer says: ${left}`}>
      <Sheet>
        <div className="px-4 py-4 sm:px-5"><p className="text-xs font-medium text-ink-muted">Example statement</p><p className="mt-1 text-base font-semibold leading-snug">{WRONG}</p></div>
        {row(true, "Quote", "found in the abstract")}
        {row(false, "Figure", "33 is not in the paper")}
      </Sheet>
      <div className="ml-6 border-l-2 border-dashed border-line-strong py-4 pl-5 text-[13px] leading-snug text-ink-soft"><span className="font-semibold text-ink">One chance to correct it.</span> The new version goes through the same checks.</div>
      <p className="rounded-card border border-warning-line bg-warning-bg px-4 py-3 text-sm leading-snug text-warning-ink sm:px-5">{left}</p>
    </Visual>
  );
}

/** The tasks for a project, in the dark band, each with a question the assistant offers. */
function AllTasks({ page }: { page: FeaturePage }) {
  const point = page.does.find((d) => d.id === "tasks")!;
  return (
    <DarkBand labelledBy="tasks-title">
      <Container>
        <div className="lg:flex lg:items-end lg:justify-between lg:gap-12">
          <h2 id="tasks-title" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">{point.title}</h2>
          <p className="mt-3 max-w-md text-balance text-base leading-relaxed text-white/75 lg:mt-0">{point.text}</p>
        </div>
        <div role="img" aria-label={`The ${TASK_COUNT} tasks: ${TASK_GROUPS.map((g) => `${g.title}: ${g.tasks.map((t) => t.label).join(", ")}`).join(". ")}.`} className="mt-10 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4">
          {TASK_GROUPS.map((g) => (
            <div key={g.title}>
              <p className="border-b border-white/25 pb-2.5 text-sm font-semibold text-white/75">{g.title}</p>
              <div className="mt-3 space-y-3">
                {g.tasks.map((t) => (
                  <div key={t.id} className="rounded-control bg-surface px-4 py-3 text-ink">
                    <p className="text-[15px] font-semibold leading-snug">{t.label}</p>
                    <p className="mt-1 text-[13px] leading-snug text-ink-soft">{t.ask}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Container>
    </DarkBand>
  );
}

/** What the answer card says about where a point comes from (components/assistant/answer-card.tsx). */
export const SOURCE_NOTES = {
  verified: "Verified in your document:",
  cited: "Exists in your project. No quotation was verified.",
  none: "AI reasoning, not tied to a document in your project. Check it yourself.",
};
const noteOf = (s?: VerifiedSource) => (!s ? SOURCE_NOTES.none : s.status === "verified" ? `${SOURCE_NOTES.verified} "${s.quote}"` : SOURCE_NOTES.cited);

export function PointSources() {
  const { blocks } = demoProtocolReview();
  return (
    <Visual label={`An example review of a protocol, with three points. ${blocks.map((b) => `${b.text} ${b.sources[0] ? `${b.sources[0].label}. ` : ""}${noteOf(b.sources[0])}`).join(" ")}`}>
      <Sheet title="Example answer" note="Review my protocol">
        {blocks.map((b) => {
          const s = b.sources[0], Icon = !s ? Info : s.status === "verified" ? BadgeCheck : BookMarked;
          return (
            <div key={b.text} className="border-b border-line px-4 py-4 last:border-b-0 sm:px-5">
              <p className="text-[15px] font-semibold leading-snug">{b.text}</p>
              <div className={`mt-2.5 flex items-start gap-2.5 text-[13px] leading-snug ${s ? "rounded-control border border-line bg-canvas px-3 py-2.5" : "text-ink-muted"}`}>
                <Icon className={`mt-px h-4 w-4 flex-none ${s?.status === "verified" ? "text-success-ink" : "text-ink-muted"}`} />
                <p className="min-w-0">{s && <span className="block font-semibold">{s.label}</span>}{s?.status === "verified" ? <span className="text-ink-soft">{SOURCE_NOTES.verified} <i>&ldquo;{s.quote}&rdquo;</i></span> : <span className={s ? "text-ink-soft" : ""}>{noteOf(s)}</span>}</p>
              </div>
            </div>
          );
        })}
      </Sheet>
    </Visual>
  );
}

function NoStrayCitations() {
  const { before, text, removed: [stray] } = demoRedaction(), gap = text.match(/\[[^\]]+\]/)![0], kept = before.match(/Placeholder et al\., \d{4}/)![0];
  const marked = (t: string, wanted: string, look: string) => {
    const [a, b] = t.split(wanted), [c, d] = a.split(kept);
    return <>{c}<span className="rounded-sm bg-success-bg px-0.5 text-success-ink">{kept}</span>{d}<span className={`rounded-sm px-0.5 ${look}`}>{wanted}</span>{b}</>;
  };
  const part = (name: string, body: ReactNode) => <Paper className="px-5 py-4"><p className="mb-1.5 font-sans text-xs font-medium text-ink-muted">{name}</p><p>{body}</p></Paper>;
  return (
    <Visual label={`An example sentence before and after the check. Before: ${before} After: ${text} The first citation is in the saved references and stays.`}>
      {part("Before the check", marked(before, stray, "bg-danger-bg text-danger-ink line-through"))}
      <ArrowDown className="mx-auto my-3 h-5 w-5 text-primary" strokeWidth={2.25} />
      {part("What you see", marked(text, gap, "bg-warning-bg text-warning-ink"))}
      <div className="mt-4 flex flex-wrap gap-2"><Tag tone="good"><Check className="h-3 w-3" strokeWidth={3} />In your references</Tag><Tag tone="bad"><X className="h-3 w-3" strokeWidth={3} />Not in your references</Tag></div>
    </Visual>
  );
}

const READS: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: FlaskConical, name: "Protocol", text: "The current version" },
  { icon: Library, name: "References", text: "Details and saved abstracts" },
  { icon: FileText, name: "PDFs", text: "Passages, with their page" },
  { icon: Newspaper, name: "Manuscript", text: "The one you choose" },
];
const GIVES: { icon: LucideIcon; name: string; text: string; button: string }[] = [
  { icon: Copy, name: "A suggestion or a rewrite", text: "Copy it, then change it as you like", button: "Copy" },
  { icon: BookMarked, name: "Papers it cited", text: "Add them to your references", button: "Save" },
  { icon: Search, name: "What to ask next", text: "A question or search to run", button: "Ask" },
];

function ReadsOnly() {
  const row = ({ icon: Icon, name, text }: { icon: LucideIcon; name: string; text: string }, end: ReactNode) => (
    <div key={name} className="flex flex-1 items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 sm:px-5">
      <Icon className="h-5 w-5 flex-none text-primary" strokeWidth={1.9} />
      <p className="min-w-0 grow text-[13px] leading-snug text-ink-muted"><span className="block text-[15px] font-semibold text-ink">{name}</span>{text}</p>{end}
    </div>
  );
  const joint = <span className="flex items-center justify-center text-primary"><ArrowRight className="h-6 w-6 max-lg:hidden" /><ArrowDown className="h-6 w-6 lg:hidden" /></span>;
  return (
    <Visual className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_2rem_auto_2rem_minmax(0,1.15fr)] lg:gap-4" label={`The assistant reads four things in a project: ${READS.map((r) => `${r.name.toLowerCase()} (${r.text.toLowerCase()})`).join(", ")}. It cannot write to them. It gives back ${GIVES.map((g) => g.name.toLowerCase()).join(", ")}, and you press the button: ${GIVES.map((g) => g.button).join(", ")}.`}>
      <Sheet title="It reads" className="flex flex-col">{READS.map((r) => row(r, <Tag>Read only</Tag>))}</Sheet>
      {joint}
      <span className="flex h-16 w-16 items-center justify-center self-center justify-self-center rounded-card bg-navy text-white"><BrainCircuit className="h-8 w-8" strokeWidth={1.7} /></span>
      {joint}
      <Sheet title="You decide" className="flex flex-col">{GIVES.map((g) => row(g, <span className="flex-none rounded-control border border-line-strong px-3 py-1.5 text-[13px] font-medium">{g.button}</span>))}</Sheet>
    </Visual>
  );
}

export function AssistantPanels({ page }: { page: FeaturePage }) {
  const point = (id: string) => page.does.find((d) => d.id === id)!;
  return (
    <>
      <section aria-label={`What ${page.name} does`} className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("literature")} tone={page.tone} span={7}><FindsPapers /></Panel>
            <Panel point={point("checks")} tone={page.tone} span={5}><ChecksStatements /></Panel>
          </PanelGrid>
        </Container>
      </section>
      <AllTasks page={page} />
      <section aria-label="Sources and access" className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("sources")} tone={page.tone} span={7}><PointSources /></Panel>
            <Panel point={point("citations")} tone={page.tone} span={5}><NoStrayCitations /></Panel>
            <Panel point={point("project")} tone={page.tone} span={12} more={<p className="type-body mt-1.5 max-lg:mt-3">Preparing a dataset? <Link href="/features/data-studio#prepare" className="font-medium text-primary underline underline-offset-2">Describe the column you need</Link> in Data Studio.</p>}><ReadsOnly /></Panel>
          </PanelGrid>
        </Container>
      </section>
    </>
  );
}
