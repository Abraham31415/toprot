import { Check, CheckCircle2, ChevronDown, FileDown, Link2, Lock, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Chart } from "@/components/datastudio/chart";
import { Container } from "@/components/ds/layout";
import { ICONS } from "@/components/ds/icons";
import type { TableCell } from "@/lib/datastudio/engine/common";
import { DEFAULT_REPORT, formatCell } from "@/lib/datastudio/report-style";
import { demoEarlier, demoResults } from "@/lib/features/demo/analysis";
import { DEMO_HISTORY, DEMO_PROTOCOL, DEMO_RESEARCHER } from "@/lib/features/demo/study";
import { DEMO_REVIEW, chaptersOf, changesIn, demoDissertation, demoOutlines, inStyle, nodeText, sectionOf, type Source } from "@/lib/features/demo/writing";
import type { FeaturePage } from "@/lib/features/pages";
import { recSummary } from "@/lib/protocol/rec";
import type { Layout, TitlePage } from "@/lib/writing/layout";
import { A4, DocText, References, TitlePageText, marginsOf } from "./doc";
import { DarkBand, Panel, PanelGrid, Paper, Sheet, Stage, Tag, Visual } from "./kit";
import { Switcher } from "./switcher";

// The Dissertation Builder page's visuals: the made-up study's dissertation, laid out and filled by the app's own code.

const CHAPTER = "Chapter 4: Findings";
const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
/** On a phone the frequency table keeps the columns a reader looks for: the category, the count and the percentages. */
const SLIM = "max-sm:[&_tr>*:nth-child(2)]:hidden max-sm:[&_tr>*:nth-child(6)]:hidden";

// --- Under the headline: where each chapter's text comes from, and a page of the results -------------------------------------------------

const SOURCES: Record<Source, { word: string; icon: (typeof ICONS)[keyof typeof ICONS]; look: string }> = {
  protocol: { word: "From your protocol", icon: ICONS.protocol, look: "bg-accent-violet text-white" },
  results: { word: "From Data Studio", icon: ICONS.statistics, look: "bg-teal-ink text-white" },
  written: { word: "Written by you", icon: ICONS.writing, look: "border border-line-strong bg-surface text-ink-soft" },
};
const Mark = ({ from }: { from: Source }) => { const s = SOURCES[from]; return <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-full ${s.look}`}><s.icon className="h-3.5 w-3.5" strokeWidth={2} /></span>; };

export function DissertationHero() {
  const doc = demoDissertation(), chapters = chaptersOf(doc).filter((c) => c.from.length), page = sectionOf(doc, CHAPTER), box = demoResults.sexes().charts.find((c) => c.kind === "box")!;
  const chart = (width: number, height: number) => <Chart untitled chart={box} style={{ width, height, fontSize: 12, palette: "toprot", yLabel: "Refractive error (dioptres)" }} />;
  return (
    <Stage>
      <Visual
        className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)] lg:gap-6"
        label={`The dissertation's contents, marked with where each chapter's text comes from: ${chapters.map((c) => `${c.title}, ${c.from.map((f) => SOURCES[f].word.toLowerCase()).join(" and ")}`).join("; ")}. Beside it, the first page of ${CHAPTER}, with the results of each specific objective in place.`}
      >
        <Sheet title="Contents" className="flex flex-col">
          <div className="flex flex-1 flex-col divide-y divide-line px-4">
            {chapters.map((c) => (
              <p key={c.title} className="flex min-h-10 flex-1 items-center justify-between gap-3 py-1.5 text-[13px] font-medium leading-snug">
                {c.title}<span className="flex flex-none gap-1">{c.from.map((f) => <Mark key={f} from={f} />)}</span>
              </p>
            ))}
          </div>
          <div className="space-y-1.5 border-t border-line bg-canvas px-4 py-3">
            {(Object.keys(SOURCES) as Source[]).map((f) => <p key={f} className="flex items-center gap-2.5 text-[13px] text-ink-soft"><Mark from={f} />{SOURCES[f].word}</p>)}
          </div>
        </Sheet>
        <div className="-mb-4 overflow-hidden rounded-t-control sm:-mb-7 lg:-mb-10">
          <Paper className="rounded-b-none px-5 pb-5 pt-6 sm:px-10 sm:pt-9">
            <div className={SLIM}><DocText nodes={page.slice(0, 4)} /></div>
            <DocText nodes={page.slice(4, 7)} />
            <div className="mt-5 max-sm:hidden [&>svg]:mx-auto">{chart(480, 240)}</div>
            <div className="mt-4 sm:hidden">{chart(330, 230)}</div>
          </Paper>
        </div>
      </Visual>
    </Stage>
  );
}

// --- The panels --------------------------------------------------------------------------------------------------------------------------

export function UpdatesItself() {
  const early = demoEarlier(), now = demoResults.prevalence(), before = early.result.tables[0], after = now.tables[0], gone = early.rows - now.n.total;
  const show = (t: typeof after, row: TableCell[], k: number) => formatCell(row[k], t.kinds?.[k], DEFAULT_REPORT);
  const table = (t: typeof after, marks: boolean) => (
    <table className={`w-full border-collapse text-left text-[13px] tabular-nums ${SLIM}`}>
      <thead><tr>{t.columns.map((c) => <th key={c} className={`border border-line-strong px-2 py-1 align-bottom font-semibold ${marks ? "bg-[#eef2f7]" : ""}`}>{c}</th>)}</tr></thead>
      <tbody>
        {t.rows.map((r, i) => (
          <tr key={i}>{t.columns.map((c, k) => {
            const value = show(t, r, k), other = show(before, before.rows[i], k);
            return <td key={c} className={`border border-line-strong px-2 py-1 ${marks && value !== other ? "bg-accent-terracotta/15 font-semibold text-accent-terracotta" : ""}`}>{value}</td>;
          })}</tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <Visual label={`The same table before and after the data changed. Before, from ${early.rows} rows: ${before.rows.map((r) => `${r[0]} ${r[2]}`).join(", ")}. After ${gone} duplicate rows were removed and the analysis was run again: ${after.rows.map((r) => `${r[0]} ${r[2]}`).join(", ")}.`}>
      <Sheet title="Before" note={`${early.rows} rows`} className="text-ink-muted"><div className="px-4 py-3.5">{table(before, false)}</div></Sheet>
      <p className="relative z-10 mx-auto -my-3 flex w-fit items-center gap-2 rounded-full border border-line bg-navy px-4 py-2 text-[13px] font-medium text-white shadow-raised"><RefreshCw className="h-3.5 w-3.5" />{gone} duplicate rows removed in Data Studio</p>
      <Paper className="px-5 pb-5 pt-7 sm:px-7">
        <DocText nodes={sectionOf(demoDissertation(), CHAPTER).slice(1, 3)} />
        <div className="mt-2">{table(after, true)}</div>
        <p className="mt-4 flex items-center gap-2 font-sans text-[13px] font-medium text-success-ink"><CheckCircle2 className="h-4 w-4 flex-none" />Results are up to date with Data Studio.</p>
      </Paper>
    </Visual>
  );
}

function FromTheProtocol() {
  const doc = demoDissertation(), approval = recSummary({ rec_approved_on: DEMO_HISTORY.amendment.approved, rec_reference: DEMO_HISTORY.reference })!;
  const nodes = [heading(1, "Chapter 3: Research methodology"), ...sectionOf(doc, "Research design").slice(0, 2), ...sectionOf(doc, "Ethical considerations")];
  return (
    <Visual label={`Protocol, version ${DEMO_HISTORY.version}, ${approval}, is linked to the methods chapter: ${nodes.map(nodeText).join(" ")}`}>
      <Sheet>
        <div className="flex items-center gap-3 px-4 py-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-accent-violet text-white"><Lock className="h-[18px] w-[18px]" /></span>
          <span className="min-w-0"><span className="block text-[15px] font-semibold leading-snug">Protocol, version {DEMO_HISTORY.version}</span><span className="block text-xs leading-snug text-ink-muted">{approval}</span></span>
        </div>
      </Sheet>
      <div className="relative mx-auto h-9 w-px bg-accent-violet"><span className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-accent-violet bg-surface text-accent-violet"><Link2 className="h-3.5 w-3.5" /></span></div>
      <div className="relative h-[21rem] overflow-hidden rounded-control lg:h-[22.5rem]">
        <Paper className="absolute inset-x-0 top-0 px-4 py-5 sm:px-5"><DocText linked nodes={nodes} /></Paper>
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface to-transparent" />
      </div>
    </Visual>
  );
}

const STYLES = [["apa", "APA"], ["elsevier-vancouver", "Vancouver"], ["harvard-cite-them-right", "Harvard"]] as const;

function KeepsItsStyle() {
  const text = { type: "doc" as const, content: sectionOf(demoDissertation(), "Chapter 2: Literature review").slice(0, 3) };
  return (
    <Switcher
      label="Citation style"
      panes={STYLES.map(([id, name]) => {
        const { doc, references } = inStyle(text, id);
        const cited = doc.content.flatMap((n) => n.content ?? []).filter((n) => n.type === "citation").map((n) => String(n.attrs?.label).replace(/<[^>]+>|&#38;/g, (m) => (m === "&#38;" ? "&" : "")));
        return {
          id, label: name,
          pane: (
            <Visual label={`A passage of the literature review in ${name} style, cited as ${cited.join(" and ")}, with its reference list.`}>
              <Paper className="px-5 py-6 [&_[data-cite]]:rounded-sm [&_[data-cite]]:bg-primary/10 [&_[data-cite]]:px-1 [&_[data-cite]]:py-0.5">
                <DocText nodes={doc.content} />
                <DocText nodes={[heading(2, "References")]} />
                <References entries={references} />
              </Paper>
            </Visual>
          ),
        };
      })}
    />
  );
}

/** Each chapter as a page with its headings and nothing under them, which is how a new report opens. */
function Outlines() {
  return (
    <Switcher
      label="Kind of report"
      panes={demoOutlines().map((o) => {
        const chapters = o.chapters.filter((c) => /^Chapter/.test(c.title)), others = o.chapters.filter((c) => !/^Chapter/.test(c.title));
        return {
          id: o.id, label: o.name,
          pane: (
            <Visual label={`The ${o.name.toLowerCase()} outline: ${o.chapters.map((c) => (c.sections.length ? `${c.title} (${c.sections.join(", ")})` : c.title)).join("; ")}.`}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {chapters.map((c) => (
                  <Paper key={c.title} className="flex min-h-44 flex-col px-3.5 pb-4 pt-3.5 !text-[13px] !leading-tight">
                    <p className="text-[15px] font-bold">{c.title.split(": ")[0]}</p><p className="mb-1.5 font-bold">{c.title.split(": ")[1]}</p>
                    {(c.sections.length ? c.sections : [""]).map((s) => <p key={s} className="mt-1.5 flex flex-1 flex-col text-ink-soft">{s}<span className="mt-auto border-b border-dotted border-line-strong pt-1.5" /></p>)}
                  </Paper>
                ))}
              </div>
              <p className="mt-4 flex flex-wrap gap-1.5">{others.map((c) => <Tag key={c.title}>{c.title}</Tag>)}</p>
            </Visual>
          ),
        };
      })}
    />
  );
}

// --- The dark band: whole pages with the margins measured --------------------------------------------------------------------------------

const LAYOUT: Pick<Layout, "font" | "size" | "margins"> = { font: "Times New Roman", size: 12, margins: "binding" };
const TITLE_PAGE: TitlePage = {
  author: DEMO_RESEARCHER, statement: "A dissertation submitted to the Department of Eye Health in partial fulfilment of the requirements for the award of a master's degree.", supervisors: "SUPERVISOR\nDemo Supervisor",
  institution: "Sample University\nDepartment of Eye Health", date: "November 2026",
};

function Measured({ children }: { children: ReactNode }) {
  const m = marginsOf(LAYOUT.margins), x = (cm: number) => `${(cm / 21) * 100}%`, y = (cm: number) => `${(cm / 29.7) * 100}%`;
  const line = "absolute border-dashed border-teal", size = "absolute text-xs font-medium tabular-nums text-[var(--toprot-logo-pages-on-dark)]", tick = "absolute bg-[var(--toprot-logo-pages-on-dark)]";
  return (
    <div className="relative pb-1 pr-16 pt-9">
      <div className="relative">
        {children}
        <div className="absolute inset-y-0 left-0 rounded-l-[3px] bg-teal/12 [background-image:repeating-linear-gradient(135deg,rgb(15_118_110/0.22)_0_1px,transparent_1px_7px)]" style={{ width: x(m.left) }} />
        <div className={`${line} inset-y-0 border-l`} style={{ left: x(m.left) }} /><div className={`${line} inset-y-0 border-l`} style={{ right: x(m.right) }} />
        <div className={`${line} inset-x-0 border-t`} style={{ top: y(m.top) }} /><div className={`${line} inset-x-0 border-t`} style={{ bottom: y(m.bottom) }} />
        <div className={`${tick} -top-2.5 left-0 h-px`} style={{ width: x(m.left) }} /><span className={`${size} -top-8 left-0 whitespace-nowrap`}>{m.left} cm for binding</span>
        <div className={`${tick} -top-2.5 right-0 h-px`} style={{ width: x(m.right) }} /><span className={`${size} -top-8 right-0 whitespace-nowrap`}>{m.right} cm</span>
        <div className={`${tick} -right-2.5 top-0 w-px`} style={{ height: y(m.top) }} /><span className={`${size} left-[calc(100%+1.125rem)] top-1 whitespace-nowrap`}>{m.top} cm</span>
        <div className={`${tick} -right-2.5 bottom-0 w-px`} style={{ height: y(m.bottom) }} /><span className={`${size} bottom-1 left-[calc(100%+1.125rem)] whitespace-nowrap`}>{m.bottom} cm</span>
      </div>
    </div>
  );
}

function YourLayout({ page }: { page: FeaturePage }) {
  const point = page.does.find((d) => d.id === "layout")!, doc = demoDissertation(), m = marginsOf(LAYOUT.margins);
  const choices = [["Font", LAYOUT.font], ["Size", `${LAYOUT.size} pt`], ["Line spacing", "1.5 lines"], ["Margins", `${m.left} cm left for binding`]], ticks = ["Title page", "Table of contents", "List of tables", "List of figures"];
  return (
    <DarkBand labelledBy="layout-title">
      <Container className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] lg:gap-16">
        <div>
          <h2 id="layout-title" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">{point.title}</h2>
          <p className="mt-3 max-w-md text-base leading-relaxed text-white/75">{point.text}</p>
          <Visual className="mt-8 !text-white" label={`The choices made here: ${choices.map(([k, v]) => `${k}, ${v}`).join("; ")}; with a ${ticks.join(", ").toLowerCase()}.`}>
            <div className="grid grid-cols-2 gap-3">
              {choices.map(([k, v]) => <div key={k}><p className="text-xs text-white/65">{k}</p><p className="mt-1 flex items-center justify-between gap-2 rounded-control border border-white/25 bg-white/[0.06] px-3 py-2 text-[13px] font-medium"><span className="truncate">{v}</span><ChevronDown className="h-3.5 w-3.5 flex-none text-white/60" /></p></div>)}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2.5">
              {ticks.map((t) => <p key={t} className="flex items-center gap-2 text-[13px]"><span className="flex h-4 w-4 flex-none items-center justify-center rounded bg-[var(--toprot-logo-pages-on-dark)] text-navy"><Check className="h-3 w-3" strokeWidth={3.5} /></span>{t}</p>)}
            </div>
          </Visual>
        </div>
        <Visual className="grid items-end gap-4 sm:grid-cols-2" label={`Two pages of the dissertation, to scale: the title page with its margins measured, ${m.left} centimetres on the left for binding and ${m.top} centimetres on the other sides, and the first page of ${CHAPTER}.`}>
          <Measured><A4 margins={LAYOUT.margins}><TitlePageText title={DEMO_PROTOCOL.study_title!} page={TITLE_PAGE} /></A4></Measured>
          <div className="pb-1 pr-16 max-sm:hidden"><A4 margins={LAYOUT.margins}><DocText nodes={sectionOf(doc, CHAPTER)} /></A4></div>
        </Visual>
      </Container>
    </DarkBand>
  );
}

/** The supervisor's comment and suggested changes. `brief` is the first paragraph alone, for a narrower panel. */
export function Reviewed({ brief = false }: { brief?: boolean }) {
  const [title, , ...rest] = sectionOf(demoDissertation(), "Chapter 5: Discussion of findings"), { doc } = inStyle({ type: "doc", content: [title, DEMO_REVIEW.paragraph, ...(brief ? [] : rest)] }, "apa"), changes = changesIn(DEMO_REVIEW.paragraph), { by, when, comment } = DEMO_REVIEW;
  return (
    <Visual
      className={`grid gap-4 ${brief ? "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" : "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-6"}`}
      label={`A paragraph of the discussion with ${changes.length} suggested changes by ${by}: ${changes.map((c) => `${c.kind === "insertion" ? "added" : "deleted"} "${c.text}"`).join(", ")}. Each can be accepted or rejected. A comment on "${comment.on}" asks: ${comment.text}`}
    >
      <Paper className={`flex flex-col px-5 pb-5 pt-6 ${brief ? "sm:px-6" : "sm:px-9 sm:pt-8 lg:text-[17px]"}`}>
        <DocText nodes={doc.content} />
        <p className="mt-auto flex items-center gap-2 pt-6 font-sans text-[13px] text-ink-muted"><FileDown className="h-4 w-4 flex-none" />In the Word file, these are tracked changes.</p>
      </Paper>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <Sheet title={`Suggested changes (${changes.length})`} note={<span className="font-medium text-primary underline">Accept all</span>}>
          {changes.map((c) => (
            <div key={c.text} className="border-t border-line px-4 py-2.5 text-[13px] first:border-t-0">
              <p className="text-xs text-ink-muted">{by} {c.kind === "insertion" ? "added" : "deleted"} · {when}</p>
              <p className="mt-0.5 leading-snug"><span className={c.kind === "insertion" ? "tc-ins" : "tc-del"}>{c.text}</span></p>
              <p className="mt-1 flex gap-3 text-xs"><span className="font-medium text-primary underline">Accept</span><span className="text-ink-soft underline">Reject</span></p>
            </div>
          ))}
        </Sheet>
        <Sheet>
          <div className="px-4 py-3 text-[13px]">
            <p className="w-fit border-b-2 border-[#f59e0b] bg-[#fef3c7] px-1 italic">{comment.on}</p>
            <p className="mt-2"><span className="font-semibold">{by}</span> <span className="text-xs text-ink-muted">{when}</span></p>
            <p className="mt-0.5 leading-snug">{comment.text}</p>
            <p className="mt-2.5 flex gap-2 text-xs font-medium"><span className="rounded-control border border-line-strong px-2.5 py-1">Reply</span><span className="rounded-control border border-line-strong px-2.5 py-1">Resolve</span></p>
          </div>
        </Sheet>
      </div>
    </Visual>
  );
}

export function DissertationPanels({ page }: { page: FeaturePage }) {
  const point = (id: string) => page.does.find((d) => d.id === id)!;
  return (
    <>
      <section aria-label={`What ${page.name} does`} className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("results")} tone={page.tone} span={7}><UpdatesItself /></Panel>
            <Panel point={point("methods")} tone={page.tone} span={5}><FromTheProtocol /></Panel>
            <Panel top point={point("citations")} tone={page.tone} span={5}><KeepsItsStyle /></Panel>
            <Panel top point={point("outline")} tone={page.tone} span={7}><Outlines /></Panel>
          </PanelGrid>
        </Container>
      </section>
      <YourLayout page={page} />
      <section aria-label="Review" className="section-y">
        <Container>
          <PanelGrid><Panel point={point("review")} tone={page.tone} span={12}><Reviewed /></Panel></PanelGrid>
        </Container>
      </section>
    </>
  );
}
