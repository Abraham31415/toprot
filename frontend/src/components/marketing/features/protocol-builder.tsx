import { ArrowRight, BadgeCheck, Check, ChevronDown, FilePenLine, Lock, Search, TriangleAlert, type LucideIcon } from "lucide-react";
import { Container } from "@/components/ds/layout";
import { DEMO_TITLE_PAGE, demoDesigns, demoFramework, demoFrameworkSvg, demoMismatch, demoProtocolDoc, demoQuality, demoSampleSize } from "@/lib/features/demo/protocol";
import { DEMO_HISTORY, DEMO_PROTOCOL, day } from "@/lib/features/demo/study";
import { DEMO_REFERENCES, inStyle, nodeText, sectionOf, sentence } from "@/lib/features/demo/writing";
import type { FeaturePage } from "@/lib/features/pages";
import { PUBLIC_TITLE_CHARS } from "@/lib/protocol/start-title";
import type { DocNode } from "@/lib/writing/doc";
import { BoxTop } from "./box-top";
import { A4, DocText, References, TitlePageText } from "./doc";
import { DarkBand, Panel, PanelGrid, Paper, Sheet, Stage, Tag, Visual } from "./kit";
import { PromptBox } from "./prompt-box";
import { Switcher } from "./switcher";

// The Protocol Builder page's visuals: the made-up study's protocol, its checks, its sample sizes and the finished document.

// --- Under the headline: the framework diagram in the document, and the checks beside it --------------------------------------------------

/** The framework on a phone, where the document's own drawing would be too small to read: the same boxes, one under the other. */
function StackedFramework() {
  const fw = demoFramework(), box = (b: (typeof fw.boxes)[number]) => (
    <div key={b.id} className="rounded-md border border-ink px-3 py-2 font-sans text-[13px] leading-snug">
      <p className="border-b border-line-strong pb-1 text-center font-semibold">{b.label}</p>
      <p className="pt-1.5 text-center">{(b.items ?? []).map((i) => i.label).join(", ")}</p>
    </div>
  );
  return (
    <div className="mt-3 sm:hidden">
      <div className="space-y-2">{fw.boxes.filter((b) => b.group !== "dependent").map(box)}</div>
      <ArrowRight className="mx-auto my-1.5 h-5 w-5 rotate-90" />
      {fw.boxes.filter((b) => b.group === "dependent").map(box)}
    </div>
  );
}

const EXAMPLE_TITLES = [
  "Prevalence of hypertension among adults in a rural district of Uganda",
  "Risk factors for neonatal sepsis at a referral hospital",
  "Outcomes of cataract surgery at a district hospital",
];

/** The top of the page: the headline over a box that takes the title of a study, which waits in the new project form. */
export function ProtocolTop({ page }: { page: FeaturePage }) {
  return (
    <BoxTop page={page} accent="section by section" named box={
      <PromptBox action="/start-protocol" name="title" label="What is your study about?" placeholder="What is your study about?" maxLength={PUBLIC_TITLE_CHARS}
        footer="Sections follow your study design" button="Start my protocol" note="Free to start with an account."
        examplesLabel="Example studies" examples={EXAMPLE_TITLES} />
    }>
      <ProtocolHero />
    </BoxTop>
  );
}

export function ProtocolHero() {
  const doc = demoProtocolDoc(), quality = demoQuality(), [heading, words] = sectionOf(doc, "Conceptual framework");
  return (
    <Stage>
      <Visual
        className="grid gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:gap-6"
        label={`A page of the protocol: the conceptual framework, with ${demoFramework().boxes.map((b) => `${b.label} (${(b.items ?? []).map((i) => i.label).join(", ")})`).join("; ")}. Beside it, the protocol's ${quality.sections.length} sections, each checked and consistent.`}
      >
        <Paper className="px-5 pb-6 pt-6 sm:px-10 sm:pb-8 sm:pt-9 lg:text-base">
          <DocText nodes={[heading, words]} />
          <div className="mt-6 hidden sm:block" dangerouslySetInnerHTML={{ __html: demoFrameworkSvg("hero") }} />
          <StackedFramework />
          <p className="mt-4 text-center text-[0.94em]"><b>Figure 1.</b> Conceptual framework</p>
        </Paper>
        <Sheet title="Protocol quality" note={`${quality.sections.length} sections`} className="flex flex-col">
          <div className="flex flex-1 flex-col divide-y divide-line px-4 max-lg:grid max-lg:grid-cols-2 max-lg:gap-x-4 max-lg:divide-y-0 max-lg:py-2">
            {quality.sections.map((s) => (
              <p key={s.key} className="flex flex-1 items-center justify-between gap-3 py-2 text-[13px] font-medium lg:min-h-10">
                {s.label}<Tag tone={s.status === "consistent" ? "good" : "warn"}><Check className="h-3 w-3" strokeWidth={3} /><span className="max-lg:hidden">{s.status === "consistent" ? "Consistent" : "Warnings"}</span></Tag>
              </p>
            ))}
          </div>
        </Sheet>
      </Visual>
    </Stage>
  );
}

/** The framework in the narrower panel of the main Features page, where the document's own drawing would also be too small: its boxes side by side. */
function FrameworkColumns() {
  const fw = demoFramework(), outcome = fw.boxes.find((b) => b.group === "dependent")!, causes = fw.boxes.filter((b) => b !== outcome);
  const title = (t: string) => <p className="mb-2.5 text-center text-sm font-bold">{t}</p>;
  const box = (b: (typeof fw.boxes)[number]) => (
    <div key={b.id} className="flex flex-col rounded-md border border-ink px-3 py-1.5 text-[13px] leading-snug">
      <p className="border-b border-line-strong pb-1 text-center font-bold">{b.label}</p>
      <ul className="my-auto py-1.5">{(b.items ?? []).map((i) => <li key={i.label}>• {i.label}{i.confounder && " (confounder)"}</li>)}</ul>
    </div>
  );
  return (
    <div className="mt-3 hidden grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)] sm:grid" style={{ fontFamily: "Arial, Helvetica, sans-serif" }}>
      {title(fw.titles.independent)}<span />{title(fw.titles.dependent)}
      <div className="grid auto-rows-fr gap-2.5">{causes.map(box)}</div>
      <div className="relative">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full text-ink">
          {causes.map((b, i) => <line key={b.id} x1="0" y1={((i + 0.5) / causes.length) * 100} x2="94" y2={50 + (i - (causes.length - 1) / 2) * 5} stroke="currentColor" strokeWidth="1.3" vectorEffect="non-scaling-stroke" strokeDasharray={fw.arrows.find((a) => a.from === b.id)?.dashed ? "5 4" : undefined} />)}
        </svg>
        {causes.map((b, i) => <span key={b.id} className="absolute right-0 -translate-y-1/2 border-y-[5px] border-l-[9px] border-y-transparent border-l-ink" style={{ top: `${50 + (i - (causes.length - 1) / 2) * 5}%` }} />)}
      </div>
      <div className="self-center">{box(outcome)}</div>
    </div>
  );
}

/** For the main Features page: the same page of the protocol, with the checks in front of it. */
export function ProtocolGlance() {
  const { sections } = demoQuality(), [heading] = sectionOf(demoProtocolDoc(), "Conceptual framework"), fw = demoFramework();
  return (
    <Visual label={`A page of a protocol with its conceptual framework: ${fw.boxes.map((b) => `${b.label} (${(b.items ?? []).map((i) => i.label).join(", ")})`).join("; ")}. In front of it, the ${sections.length} sections of the protocol, each checked and consistent: ${sections.map((s) => s.label).join(", ")}.`}>
      <Paper className="px-5 pb-20 pt-6 sm:px-7 sm:pb-24">
        <DocText nodes={[heading]} />
        <FrameworkColumns />
        <StackedFramework />
      </Paper>
      <Sheet title="Protocol quality" note={`${sections.length} sections`} className="relative mx-3 -mt-14 sm:mx-6 sm:-mt-16">
        <div className="grid grid-cols-2 gap-x-4 px-4 sm:gap-x-6 py-2.5">
          {sections.map((s) => <p key={s.key} className="flex items-center gap-2 py-1 text-[13px] font-medium leading-tight"><span className="flex h-4 w-4 flex-none items-center justify-center rounded-full bg-success-ink text-white"><Check className="h-2.5 w-2.5" strokeWidth={4} /></span><span>{s.label}</span></p>)}
        </div>
      </Sheet>
    </Visual>
  );
}

// --- The panels --------------------------------------------------------------------------------------------------------------------------

function FitsTheDesign() {
  return (
    <Switcher
      label="Study design"
      panes={demoDesigns().map((d) => {
        const used = d.sections.filter((s) => s.used), shown = d.questions.slice(0, d.questions.length > 6 ? 5 : 6), more = d.questions.length - shown.length;
        return {
          id: d.id, label: d.name,
          pane: (
            <Visual className="grid gap-4 sm:grid-cols-2" label={`A ${d.design.toLowerCase()} has ${used.length} sections: ${used.map((s) => s.label).join(", ")}. It is asked about: ${d.questions.map((q) => q.label).join(", ")}.`}>
              <Sheet title="Sections" note={`${used.length} of ${d.sections.length}`}>
                <div className="px-4 py-2.5">
                  {d.sections.map((s) => (
                    <p key={s.key} className={`flex items-center gap-2.5 py-[5px] text-[13px] ${s.used ? "font-medium" : "text-ink-muted/70 line-through"}`}>
                      <span className={`flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full ${s.used ? "bg-accent-violet text-white" : "border border-dashed border-line-strong"}`}>{s.used && <Check className="h-3 w-3" strokeWidth={3} />}</span>{s.label}
                    </p>
                  ))}
                </div>
              </Sheet>
              <Sheet title="Asked for this design" note={`${d.questions.length} questions`} className="flex flex-col">
                <div className="flex flex-1 flex-col gap-2 px-4 pb-3.5 pt-2.5">
                  {shown.map((q) => (
                    <div key={q.label} className={`flex flex-col ${q.list ? "" : "flex-1"}`}>
                      <p className="truncate text-xs font-medium">{q.label}</p>
                      <p className="mt-1 flex min-h-8 flex-1 items-start justify-between gap-2 rounded-control border border-line-strong px-2.5 py-1 text-[13px] leading-snug text-ink-soft"><span className="line-clamp-2">{q.answer}</span>{q.list && <ChevronDown className="mt-0.5 h-3.5 w-3.5 flex-none text-ink-muted" />}</p>
                    </div>
                  ))}
                  {more > 0 && <p className="text-xs text-ink-muted">and {more} more</p>}
                </div>
              </Sheet>
            </Visual>
          ),
        };
      })}
    />
  );
}

function ChecksAsYouWrite() {
  const m = demoMismatch();
  const row = (label: string, value: string) => <div className="px-4 py-3"><p className="text-xs font-medium text-ink-muted">{label}</p><p className="mt-0.5 text-[15px] font-semibold leading-snug">{value}</p></div>;
  return (
    <Visual label={`A check in the protocol. ${m.message} With the formula for ${m.right.toLowerCase()}, the two agree.`}>
      <Sheet>{row("Sample size, specific objective 2", m.wrong)}</Sheet>
      <div className="relative z-10 mx-auto -my-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-warning-line bg-warning-bg text-lg font-bold text-warning-ink shadow-card">≠</div>
      <Sheet>
        {row("Planned analysis, specific objective 2", m.analysis)}
        <p className="flex gap-2.5 border-t border-warning-line bg-warning-bg px-4 py-3 text-[13px] leading-snug text-warning-ink"><TriangleAlert className="mt-px h-4 w-4 flex-none" /><span>{m.message}</span></p>
      </Sheet>
      <div className="my-3 h-5 border-l-2 border-dashed border-line-strong ml-[calc(50%-1px)]" />
      <Sheet className="border-success-line">
        <div className="flex items-center justify-between gap-3 px-4 py-3"><div><p className="text-xs font-medium text-ink-muted">Sample size, specific objective 2</p><p className="mt-0.5 text-[15px] font-semibold leading-snug">{m.right}</p></div><Tag tone="good"><Check className="h-3 w-3" strokeWidth={3} />Consistent</Tag></div>
      </Sheet>
    </Visual>
  );
}

const ACROSS = 36, STEP = 10;

export function SizeForEachObjective() {
  const s = demoSampleSize(), rows = Math.ceil(s.recruit / ACROSS);
  return (
    <Visual label={`Sample sizes: ${s.rows.map((r) => `${r.label}, ${r.method}, ${r.n}`).join("; ")}. The largest, ${s.needed}, sets the study's size. Allowing for ${Math.round(s.nonresponse * 100)}% who do not take part, the study recruits ${s.recruit}.`}>
      <Sheet className="px-4 pb-4 pt-3.5 sm:px-5">
        <div className="space-y-3">
          {s.rows.map((r) => (
            <div key={r.label}>
              <p className="flex items-baseline justify-between gap-3 text-[13px]"><span className="truncate"><span className="font-medium">{r.label}</span> <span className="text-ink-muted">{r.method.replace(/ \(.*\)$/, "")}</span></span><span className={`tabular-nums ${r.largest ? "text-[15px] font-semibold" : "text-ink-muted"}`}>{r.n}</span></p>
              <div className="mt-1.5 h-2 rounded-full bg-accent-violet/10"><div className={`h-full rounded-full ${r.largest ? "bg-accent-violet" : "bg-accent-violet/35"}`} style={{ width: `${(r.n / s.recruit) * 100}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <p className="flex items-end justify-between gap-3"><span><span className="block text-xs font-medium text-ink-muted">Children to recruit</span><span className="text-[2.5rem] font-semibold leading-none tracking-[-0.03em] tabular-nums">{s.recruit}</span></span>
            <span className="space-y-1 text-right text-xs text-ink-muted"><span className="flex items-center justify-end gap-1.5">{s.needed} needed<span className="h-2 w-2 rounded-full bg-accent-violet" /></span><span className="flex items-center justify-end gap-1.5">{s.recruit - s.needed} for non-response<span className="h-2 w-2 rounded-full border border-accent-violet" /></span></span></p>
          <svg viewBox={`0 0 ${ACROSS * STEP} ${rows * STEP}`} className="mt-3 w-full text-accent-violet" aria-hidden="true">
            {Array.from({ length: s.recruit }, (_, i) => {
              const x = (i % ACROSS) * STEP + STEP / 2, y = Math.floor(i / ACROSS) * STEP + STEP / 2;
              return i < s.needed ? <circle key={i} cx={x} cy={y} r={3.4} fill="currentColor" /> : <circle key={i} cx={x} cy={y} r={2.9} fill="none" stroke="currentColor" />;
            })}
          </svg>
        </div>
      </Sheet>
    </Visual>
  );
}

function RealReferences() {
  const { doc, references } = inStyle({ type: "doc", content: [sentence("Long hours of close work and little time outdoors have both been linked with myopia in school children ", 2, ".")] }, "apa");
  const papers = DEMO_REFERENCES.slice(1, 3) as { title: string; author: { family: string }[]; issued: { "date-parts": number[][] }; "container-title": string }[];
  return (
    <Visual className="space-y-3" label={`A search in Europe PMC, OpenAlex and Semantic Scholar finds two sample papers. One is saved and cited: ${nodeText(doc.content[0])}`}>
      <Sheet>
        <div className="flex items-center gap-2 border-b border-line px-3 py-2.5 sm:px-4">
          <span className="flex min-w-0 flex-1 items-center gap-2 rounded-control border border-line-strong px-3 py-1.5 text-[13px]"><Search className="h-4 w-4 flex-none text-ink-muted" /><span className="truncate">myopia school children time outdoors</span></span>
          <span className="flex-none rounded-control bg-primary px-3 py-1.5 text-[13px] font-medium text-white">Search</span>
        </div>
        {papers.map((p, i) => (
          <div key={p.title} className="flex items-center justify-between gap-4 border-b border-line px-4 py-3 last:border-b-0">
            <span className="min-w-0"><span className="block text-[13px] font-medium leading-snug">{p.title}</span><span className="mt-0.5 block text-xs text-ink-muted">{p.author[0].family}{p.author.length > 1 ? " et al." : ""}, {p.issued["date-parts"][0][0]} · {p["container-title"]}</span></span>
            {i ? <span className="flex-none rounded-control border border-line-strong px-2.5 py-1 text-xs font-medium">Save and cite</span> : <Tag tone="good"><Check className="h-3 w-3" strokeWidth={3} />Saved and cited</Tag>}
          </div>
        ))}
      </Sheet>
      <Paper className="px-5 py-5 sm:px-7">
        <DocText nodes={[{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Background" }] }, ...doc.content, { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "References" }] }]} />
        <References entries={references} />
      </Paper>
    </Visual>
  );
}

const PAGE = "w-[15.5rem] flex-none shadow-raised sm:w-[17.5rem]";

/** The finished document in the dark band: whole pages, to scale, in a row that runs past the edge of the screen. */
function WholeDocument({ page }: { page: FeaturePage }) {
  const doc = demoProtocolDoc(), point = page.does.find((d) => d.id === "document")!;
  const parts = (...headings: string[]) => headings.flatMap((h) => sectionOf(doc, h)), chapter = (title: string): DocNode => ({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: title }] });
  const pages: { name: string; nodes: DocNode[] }[] = [
    { name: "Background, problem and objectives", nodes: [chapter("Chapter one: Introduction"), ...parts("Background", "Problem statement", "Justification", "Research questions", "Objectives")] },
    { name: "Conceptual framework", nodes: [...parts("Conceptual framework"), { type: "drawing", attrs: { svg: demoFrameworkSvg("page") } }, ...parts("Scope of the study")] },
    { name: "Study design and sample size", nodes: [chapter("Chapter three: Methodology"), ...parts("Study design", "Study setting", "Study period", "Study population and eligibility", "Sample size")] },
    { name: "Variables and data collection", nodes: parts("Sampling procedure", "Study variables", "Data collection", "Quality control") },
    { name: "Analysis and ethics", nodes: parts("Data management and analysis", "Ethical considerations", "Study limitations", "Dissemination of results") },
    { name: "Consent form", nodes: [chapter("Appendices"), ...parts("Appendix 1: Consent form")] },
    { name: "Budget and work plan", nodes: parts("Appendix 3: Study budget", "Appendix 4: Work plan and timeline") },
  ];
  return (
    <DarkBand labelledBy="document-title">
      <Container className="lg:flex lg:items-end lg:justify-between lg:gap-12">
        <h2 id="document-title" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">{point.title}</h2>
        <p className="mt-3 max-w-md text-balance text-base leading-relaxed text-white/75 lg:mt-0">{point.text}</p>
      </Container>
      <div tabIndex={0} role="group" aria-label="Pages of the protocol document" className="mt-10 overflow-x-auto pb-4 [scrollbar-color:rgb(255_255_255/0.3)_transparent] [scrollbar-width:thin] lg:mt-12">
        <div role="img" aria-label={`Pages from the finished protocol: the title page, ${pages.map((p) => p.name.toLowerCase()).join(", ")}.`} className="flex w-max gap-5 px-4 sm:gap-7 sm:px-6 lg:px-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))]">
          <figure className={PAGE}><A4><TitlePageText title={DEMO_PROTOCOL.study_title!} page={DEMO_TITLE_PAGE} /></A4></figure>
          {pages.map((p) => <figure key={p.name} className={PAGE}><A4><DocText nodes={p.nodes} /></A4></figure>)}
        </div>
      </div>
    </DarkBand>
  );
}

function ApprovalRecord() {
  const h = DEMO_HISTORY;
  const steps: { icon: LucideIcon; look: string; name: string; when: string; text: string }[] = [
    { icon: FilePenLine, look: "border border-line-strong bg-surface text-ink-soft", name: "Draft", when: "Open to change", text: "You and your supervisor work on version 1." },
    { icon: Lock, look: "bg-navy text-white", name: "Registered", when: day(h.registered), text: "Version 1 is locked." },
    { icon: BadgeCheck, look: "bg-success-ink text-white", name: "REC approved", when: day(h.approved), text: `Reference ${h.reference}` },
    { icon: FilePenLine, look: "bg-accent-violet text-white", name: "Amendment", when: day(h.amendment.on), text: `Reason: ${h.amendment.reason.toLowerCase()}.` },
    { icon: BadgeCheck, look: "bg-success-ink text-white", name: "Version 2 approved", when: day(h.amendment.approved), text: "Until then, version 1 applied." },
  ];
  return (
    <Visual label={`The record of one protocol: ${steps.map((s) => `${s.name}, ${s.when}. ${s.text}`).join(" ")}`}>
      <Sheet className="px-5 py-6 sm:px-7 lg:py-8">
        <div className="lg:grid lg:grid-cols-5 lg:gap-x-5">
          {steps.map((s, i) => (
            <div key={s.name} className="relative flex gap-4 pb-6 last:pb-0 lg:block lg:pb-0">
              {i < steps.length - 1 && <span className="absolute bottom-0 left-5 top-10 w-px bg-line-strong lg:-right-5 lg:bottom-auto lg:left-10 lg:top-5 lg:h-px lg:w-auto" />}
              <span className={`relative flex h-10 w-10 flex-none items-center justify-center rounded-full ${s.look}`}><s.icon className="h-5 w-5" strokeWidth={1.9} /></span>
              <div className="min-w-0 lg:mt-4"><p className="text-[15px] font-semibold leading-snug">{s.name}</p><p className="text-[13px] font-medium text-ink-soft">{s.when}</p><p className="mt-1 text-[13px] leading-snug text-ink-muted">{s.text}</p></div>
            </div>
          ))}
        </div>
      </Sheet>
    </Visual>
  );
}

export function ProtocolPanels({ page }: { page: FeaturePage }) {
  const point = (id: string) => page.does.find((d) => d.id === id)!;
  return (
    <>
      <section aria-label={`What ${page.name} does`} className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("design")} tone={page.tone} span={7}><FitsTheDesign /></Panel>
            <Panel point={point("checks")} tone={page.tone} span={5}><ChecksAsYouWrite /></Panel>
            <Panel point={point("sizes")} tone={page.tone} span={5}><SizeForEachObjective /></Panel>
            <Panel point={point("references")} tone={page.tone} span={7}><RealReferences /></Panel>
          </PanelGrid>
        </Container>
      </section>
      <WholeDocument page={page} />
      <section aria-label="Approval" className="section-y">
        <Container>
          <PanelGrid><Panel point={point("approval")} tone={page.tone} span={12}><ApprovalRecord /></Panel></PanelGrid>
        </Container>
      </section>
    </>
  );
}
