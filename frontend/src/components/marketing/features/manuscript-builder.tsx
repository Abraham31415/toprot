import { Check, CircleDashed, FileArchive, Folder, Minus, TriangleAlert } from "lucide-react";
import { Container } from "@/components/ds/layout";
import { ARTICLE_TITLE, DEMO_PACKAGE, demoChecklist, demoFlow, demoJournal, demoReady, demoTemplates, type Part } from "@/lib/features/demo/article";
import { DEMO_RESEARCHER } from "@/lib/features/demo/study";
import { demoArticle, inStyle, nodeText, sectionOf, sentence } from "@/lib/features/demo/writing";
import type { FeaturePage } from "@/lib/features/pages";
import type { DocNode } from "@/lib/writing/doc";
import { DocText, References } from "./doc";
import { DarkBand, Panel, PanelGrid, Paper, Sheet, Stage, Tag, Visual } from "./kit";
import { Switcher } from "./switcher";

// The Manuscript Builder page's visuals: the made-up dissertation cut to an article by the app's own code, then checked for a journal.

const words = (n: number) => `${n.toLocaleString("en-GB")} words`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const light = (token: string) => `color-mix(in oklab, var(${token}) 52%, white)`;

// --- Under the headline: the chapters flow into the article ------------------------------------------------------------------------------

/** One colour for each part of the article, followed from the chapter it came from. */
const HUES = [light("--color-primary"), light("--color-accent-violet"), "var(--toprot-logo-pages-on-dark)", light("--color-accent-amber"), light("--color-accent-terracotta")];
/** A part's height in pixels: room for its name and a line of its text, and more for more words. A chapter that is left out is thin. */
const tall = (p: Part & { to?: string | null }) => (p.to === null ? 32 : 48 + p.words * 0.1);
const LEFT_GAP = 7, RIGHT_GAP = 16, TITLE = 108;

/** Parts one under the other: where each one starts, from `y` down. */
function stack<T>(parts: T[], height: (p: T) => number, gap: number, y: number): (T & { y: number; h: number })[] {
  return parts.map((p) => { const at = { ...p, y, h: height(p) }; y += at.h + gap; return at; });
}

/** A part's own sentences, without its subheadings and table titles. */
function prose(nodes: DocNode[]): string {
  const flat = (n: DocNode): string => (n.type === "hardBreak" ? " " : n.text ?? (n.content ?? []).map(flat).join(""));
  return nodes.map((n) => (n.type === "paragraph" ? flat(n) : n.type === "heading" || n.type === "table" ? "" : prose(n.content ?? []))).filter((t) => t && !/^Table \d/.test(t)).map((t) => (/[.:;]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`)).join(" ").replace(/ (?=[.,])/g, "");
}

function Flow() {
  const { from, to } = demoFlow(), hue = (title: string) => HUES[to.findIndex((t) => t.title === title) % HUES.length];
  const left = stack(from, tall, LEFT_GAP, 0), last = left.at(-1)!, height = last.y + last.h;
  const right = stack(to, (p) => tall(from.find((f) => f.to === p.title)!), RIGHT_GAP, TITLE);
  const body = (title: string) => prose(sectionOf(demoArticle().doc, title)).slice(0, 460);
  const sum = (list: Part[]) => list.reduce((n, p) => n + p.words, 0);
  return (
    <>
      <div className="mb-3 grid grid-cols-[minmax(0,0.8fr)_2.5rem_minmax(0,1fr)] text-white sm:grid-cols-[minmax(0,0.85fr)_minmax(5rem,0.42fr)_minmax(0,1.25fr)]">
        <p className="text-sm font-semibold sm:text-base">Your dissertation<span className="block text-xs font-normal text-white/65">{words(sum(from))}</span></p><span />
        <p className="text-sm font-semibold sm:text-base">Your article<span className="block text-xs font-normal text-white/65">{words(sum(to))}</span></p>
      </div>
      <div className="grid grid-cols-[minmax(0,0.8fr)_2.5rem_minmax(0,1fr)] sm:grid-cols-[minmax(0,0.85fr)_minmax(5rem,0.42fr)_minmax(0,1.25fr)]" style={{ height }}>
        <div className="relative">
          {left.map((p) => (
            <div key={p.title} className={`absolute inset-x-0 flex items-center justify-between gap-2 px-3 text-xs font-medium sm:px-4 sm:text-[13px] ${p.to ? "rounded-l-control bg-surface text-ink" : "rounded-control border border-dashed border-white/30 text-white/60"}`} style={{ top: p.y, height: p.h }}>
              <span className="truncate">{p.title.split(": ")[0]}<span className="max-sm:hidden">{p.title.includes(": ") ? `: ${p.title.split(": ")[1]}` : ""}</span></span>
              <span className={`flex-none text-xs font-normal max-sm:hidden ${p.to ? "text-ink-muted" : ""}`}>{p.to ? words(p.words) : "left out"}</span>
            </div>
          ))}
        </div>
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
          {left.filter((p) => p.to).map((p) => {
            const a = p.y, b = right.find((r) => r.title === p.to)!.y;
            return <path key={p.title} d={`M0 ${a}C50 ${a} 50 ${b} 100 ${b}V${b + p.h}C50 ${b + p.h} 50 ${a + p.h} 0 ${a + p.h}Z`} fill={hue(p.to!)} fillOpacity={0.78} />;
          })}
        </svg>
        <div className="relative overflow-hidden rounded-control bg-surface" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
          <div className="px-3 pt-4 text-center sm:px-8 sm:pt-6">
            <p className="text-[13px] font-bold leading-snug sm:text-lg">{ARTICLE_TITLE}</p><p className="mt-1 text-xs text-ink-soft sm:text-sm">{DEMO_RESEARCHER}</p>
          </div>
          {right.map((p) => (
            <div key={p.title} className="absolute inset-x-0 overflow-hidden border-l-[6px] pl-3 pr-3 sm:pl-5 sm:pr-8" style={{ top: p.y, height: p.h, borderColor: hue(p.title) }}>
              <p className="flex items-baseline justify-between gap-3"><span className="text-[15px] font-bold sm:text-[17px]">{p.title}</span>
                <span className="flex-none font-sans text-xs text-ink-muted max-sm:hidden">{[words(p.words), p.tables && plural(p.tables, "table"), p.citations && plural(p.citations, "citation")].filter(Boolean).join(" · ")}</span></p>
              {p.tables > 3
                ? <div className="mt-1.5 flex gap-2">{Array.from({ length: p.tables }, (_, i) => <span key={i} className={`grid h-9 w-10 flex-none grid-cols-3 gap-px overflow-hidden rounded-[3px] border border-line-strong bg-line sm:w-12 ${i > 2 ? "max-sm:hidden" : ""}`}>{Array.from({ length: 12 }, (_, k) => <span key={k} className={k < 3 ? "bg-surface-soft" : "bg-surface"} />)}</span>)}</div>
                : <p className="overflow-hidden text-xs leading-[1.4] text-ink-soft [mask-image:linear-gradient(black_calc(100%-1rem),transparent)] sm:text-[13px]" style={{ height: p.h - 25 }}>{body(p.title)}</p>}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function ManuscriptHero() {
  const { from } = demoFlow(), used = from.filter((p) => p.to), rest = from.filter((p) => !p.to);
  return <Stage><Visual label={`The dissertation becomes an article: ${used.map((p) => `${p.title} becomes ${p.to}, ${words(p.words)}`).join("; ")}. Left out: ${rest.map((p) => p.title).join(", ")}.`}><Flow /></Visual></Stage>;
}

// --- The panels --------------------------------------------------------------------------------------------------------------------------

export function TheArticle() {
  const { doc } = demoArticle(), nodes = inStyle({ type: "doc", content: [...sectionOf(doc, "Abstract"), ...sectionOf(doc, "Introduction").slice(0, 5)] }, "plos").doc.content, results = sectionOf(doc, "Results");
  return (
    <Visual className="relative -mb-4 -mr-4 min-h-[27rem] flex-1 overflow-hidden sm:-mb-7 sm:-mr-7 sm:min-h-[29rem] sm:rounded-br-frame" label={`Two pages of the article: the first, with its title, abstract and introduction, and the results, with their tables. The article reads: ${nodes.map(nodeText).join(" ").slice(0, 300)}`}>
      <Paper className="absolute left-0 right-4 top-0 min-h-full px-5 py-6 !text-[13px] !leading-normal sm:right-auto sm:w-[51%]">
        <p className="mb-1 text-balance text-center text-[15px] font-bold leading-snug">{ARTICLE_TITLE}</p><p className="mb-3 text-center">{DEMO_RESEARCHER}</p>
        <DocText nodes={nodes} />
      </Paper>
      <Paper className="absolute left-[54%] top-12 min-h-full w-[30rem] px-5 py-6 !text-[13px] !leading-normal max-sm:hidden"><DocText nodes={results.slice(0, 14)} /></Paper>
    </Visual>
  );
}

function Templates() {
  const all = demoTemplates();
  return (
    <Visual className="grid grid-cols-2 gap-3 sm:grid-cols-3" label={`Six article templates: ${all.map((t) => `${t.name}, written to ${t.guideline}, with ${t.sections.length} headings`).join("; ")}.`}>
      {all.map((t) => (
        <Sheet key={t.id} className="flex flex-col px-3 pb-3 pt-3.5">
          <div className="mb-3 flex h-28 flex-col gap-[3px] overflow-hidden [mask-image:linear-gradient(black_80%,transparent)]">
            {t.sections.map((s, i) => <span key={i} className={`flex-none rounded-full ${s.level === 1 ? "mt-[3px] h-[5px] bg-primary/70 first:mt-0" : "ml-2.5 h-[3px] bg-line-strong"}`} style={{ width: `${Math.min(s.level === 1 ? 82 : 78, 16 + s.title.length * 2.1)}%` }} />)}
          </div>
          <p className="mt-auto text-[15px] font-semibold tracking-[-0.01em]">{t.guideline}</p><p className="text-xs leading-snug text-ink-muted">{t.name}</p>
        </Sheet>
      ))}
    </Visual>
  );
}

// --- The dark band: the article against each journal's limits ----------------------------------------------------------------------------

/** Journals whose citation style the site already holds, with the style each one uses. */
const JOURNALS = [["bjo", "British Journal of Ophthalmology", "bmj"], ["jama", "JAMA", "american-medical-association"], ["lancet", "The Lancet", "the-lancet"], ["plos-one", "PLOS ONE", "plos"]] as const;

function Limits({ id, style }: { id: string; style: string }) {
  const { journal, limits, unknown, missing } = demoJournal(id), n = (x: number) => x.toLocaleString("en-GB");
  const { doc, references } = inStyle({ type: "doc", content: [sentence("School surveys have found that many children with myopia do not know they have it", 1, "."), sentence("Children who spend more of the day outdoors tend to have less myopia", 2, ".")] }, style);
  return (
    <Visual
      className="grid gap-6 !text-white lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-10"
      label={`The article against ${journal.name}: ${limits.map((l) => `${l.label}, ${n(l.have)} of ${n(l.limit)}${l.over ? `, ${l.have - l.limit} over` : ""}`).join("; ")}.${missing.length ? ` Still to add: ${missing.map((m) => m.label).join(", ")}.` : ""}`}
    >
      <div className="space-y-6">
        {limits.map((l) => (
          <div key={l.label}>
            <p className="flex items-baseline justify-between gap-4"><span className="text-[15px] font-medium">{l.label}</span>
              <span className="text-sm tabular-nums text-white/70"><span className={`text-lg font-semibold ${l.over ? "text-warning-line" : "text-white"}`}>{n(l.have)}</span>{` of ${n(l.limit)}${l.unit ? ` ${l.unit}` : ""}${l.over ? `, ${l.have - l.limit} over` : ""}`}</span></p>
            <div className="relative mt-2 h-3 rounded-full bg-white/12">
              <div className={`h-full rounded-full ${l.over ? "bg-warning-line" : "bg-[var(--toprot-logo-pages-on-dark)]"}`} style={{ width: `${Math.max(3, (l.have / Math.max(l.limit, l.have)) * 100)}%` }} />
              {l.over && <span className="absolute -inset-y-1.5 w-0.5 bg-white" style={{ left: `${(l.limit / l.have) * 100}%` }} />}
            </div>
          </div>
        ))}
        {missing.length > 0 && <p className="flex flex-wrap items-center gap-2 pt-1 text-sm text-white/70">Still to add:{missing.map((m) => <span key={m.id} className="rounded-full border border-white/30 px-3 py-1 text-[13px] font-medium text-white">{m.label}</span>)}</p>}
        {unknown.length > 0 && <p className="text-sm leading-relaxed text-white/60">No limit recorded for {unknown.length > 1 ? `${unknown.slice(0, -1).join(", ")} or ${unknown.at(-1)}` : unknown[0]}.</p>}
      </div>
      <Paper className="self-start px-5 py-6 text-ink sm:px-7 [&_[data-cite]]:rounded-sm [&_[data-cite]]:bg-primary/10 [&_[data-cite]]:px-0.5">
        <DocText nodes={doc.content} />
        <DocText nodes={[{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "References" }] }]} />
        <References entries={references} />
      </Paper>
    </Visual>
  );
}

function JournalLimits({ page }: { page: FeaturePage }) {
  const point = page.does.find((d) => d.id === "journal")!;
  return (
    <DarkBand labelledBy="journal-title">
      <Container>
        <div className="lg:flex lg:items-end lg:justify-between lg:gap-12">
          <h2 id="journal-title" className="text-[1.75rem] font-semibold leading-tight tracking-[-0.02em] sm:text-[2.25rem]">{point.title}</h2>
          <p className="mt-3 max-w-lg text-balance text-base leading-relaxed text-white/75 lg:mt-0">{point.text}</p>
        </div>
        <Switcher dark className="mt-9 lg:mt-11 [&>[role=tabpanel]]:mt-9" label="Journal" panes={JOURNALS.map(([id, label, style]) => ({ id, label, pane: <Limits id={id} style={style} /> }))} />
      </Container>
    </DarkBand>
  );
}

const MARK = {
  reported: { look: "border-teal-ink bg-teal-ink text-white", icon: <Check className="h-3 w-3" strokeWidth={3.5} /> },
  not_applicable: { look: "border-line-strong bg-canvas text-ink-muted", icon: <Minus className="h-3 w-3" strokeWidth={3} /> },
  missing: { look: "border-warning-line bg-warning-bg text-warning-ink", icon: null },
  unsure: { look: "border-line-strong bg-surface text-ink-muted", icon: null },
} as const;

export function Checklist() {
  const c = demoChecklist(), sections = [...new Set(c.items.map((i) => i.section))], next = c.items.find((i) => i.status === "missing" && i.section === "Discussion")!;
  return (
    <Visual label={`The ${c.name} checklist, ${c.items.length} items, marked one by one. Not yet reported: ${c.items.filter((i) => i.status === "missing").map((i) => `item ${i.key}, ${i.topic}`).join("; ")}.`}>
      <Sheet title={c.name} note={`${c.items.length} items`}>
        <div className="space-y-3 px-4 py-4">
          {sections.map((s) => (
            <div key={s} className="gap-3 sm:grid sm:grid-cols-[6.75rem_minmax(0,1fr)] sm:items-start">
              <p className="pt-1.5 text-[13px] font-medium leading-tight max-sm:mb-1.5">{s}</p>
              <div className="flex flex-wrap gap-1.5">
                {c.items.filter((i) => i.section === s).map((i) => <span key={i.key} className={`flex h-9 w-9 flex-col items-center justify-center rounded-control border text-xs font-semibold leading-none tabular-nums ${MARK[i.status].look} ${i.key === next.key ? "ring-2 ring-primary ring-offset-2" : ""}`}>{i.key}{MARK[i.status].icon}</span>)}
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-line bg-canvas px-4 py-3.5">
          <p className="text-[13px] font-semibold leading-snug">{next.key}. {next.topic}</p>
          <p className="mt-2.5 flex flex-wrap gap-1.5">{(["reported", "not_applicable", "missing"] as const).map((m) => <span key={m} className={`rounded-full border px-2.5 py-1 text-xs font-medium ${m === next.status ? "border-navy bg-navy text-white" : "border-line-strong bg-surface text-ink-soft"}`}>{c.words[m]}</span>)}</p>
        </div>
      </Sheet>
    </Visual>
  );
}

const READY = {
  ok: { icon: Check, look: "bg-success-bg text-success-ink border-success-line" }, todo: { icon: TriangleAlert, look: "bg-warning-bg text-warning-ink border-warning-line" }, open: { icon: CircleDashed, look: "bg-canvas text-ink-muted border-line" },
} as const;

function Ready() {
  const { journal, items, fix } = demoReady("pamj"), todo = items.filter((i) => i.status === "todo").length;
  return (
    <Visual label={`Ready to submit? The list for ${journal.name}, ${todo} to do: ${items.map((i) => `${i.label}, ${i.detail}`).join(" ")}`}>
      <Sheet title="Ready to submit?" note={<span className="font-semibold text-warning-ink">{todo} to do</span>}>
        <div className="divide-y divide-line px-4 sm:px-5">
          {items.map((i) => {
            const r = READY[i.status];
            return (
              <div key={i.id} className="flex gap-3.5 py-3.5">
                <span className={`mt-px flex h-6 w-6 flex-none items-center justify-center rounded-full border ${r.look}`}><r.icon className="h-3.5 w-3.5" strokeWidth={2.5} /></span>
                <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold leading-snug">{i.label}</p><p className="text-[13px] leading-snug text-ink-muted">{i.detail}</p>
                  {i.id === "journal" && <p className="mt-2 flex flex-wrap gap-1.5">{fix.map((f) => <Tag key={f.id} tone="warn">{f.label}</Tag>)}</p>}</div>
              </div>
            );
          })}
        </div>
      </Sheet>
    </Visual>
  );
}

const EXT: Record<string, string> = { docx: "bg-primary/10 text-primary", xlsx: "bg-teal/10 text-teal-ink", csv: "bg-teal/10 text-teal-ink", py: "bg-accent-amber/10 text-accent-amber", ris: "bg-accent-ocean/10 text-accent-ocean", bib: "bg-accent-ocean/10 text-accent-ocean" };

function Files() {
  const { name, folders } = DEMO_PACKAGE;
  return (
    <Visual label={`The ZIP file ${name} with ${folders.map((f) => `${f.name}: ${f.files.join(", ")}`).join("; ")}; and README.txt.`}>
      <div className="mx-auto flex w-fit max-w-full items-center gap-3 rounded-card border border-line bg-navy px-5 py-3.5 text-white shadow-raised">
        <FileArchive className="h-6 w-6 flex-none text-[var(--toprot-logo-pages-on-dark)]" strokeWidth={1.75} /><span className="min-w-0"><span className="block truncate text-[15px] font-semibold">{name}</span><span className="block text-xs text-white/65">With README.txt, a list of every file</span></span>
      </div>
      <div className="mx-auto h-5 w-px bg-line-strong" />
      <div className="grid gap-3 border-t border-line-strong pt-5 sm:grid-cols-2 lg:grid-cols-3">
        {folders.map((f) => (
          <Sheet key={f.name} className="px-4 py-3.5">
            <p className="flex items-center gap-2 text-[15px] font-semibold"><Folder className="h-[18px] w-[18px] fill-primary/15 text-primary" strokeWidth={1.75} />{f.name}</p>
            <div className="mt-2.5 space-y-1.5">
              {f.files.map((file) => { const at = file.lastIndexOf("."), ext = file.slice(at + 1); return <p key={file} className="flex items-center gap-2 text-[13px] text-ink-soft"><span className={`w-11 flex-none rounded px-1 py-0.5 text-center font-mono text-xs font-medium ${EXT[ext]}`}>{ext}</span><span className="truncate">{file.slice(0, at).replaceAll("_", " ")}</span></p>; })}
            </div>
          </Sheet>
        ))}
      </div>
    </Visual>
  );
}

export function ManuscriptPanels({ page }: { page: FeaturePage }) {
  const point = (id: string) => page.does.find((d) => d.id === id)!;
  return (
    <>
      <section aria-label={`What ${page.name} does`} className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("report")} tone={page.tone} span={7}><TheArticle /></Panel>
            <Panel point={point("templates")} tone={page.tone} span={5}><Templates /></Panel>
          </PanelGrid>
        </Container>
      </section>
      <JournalLimits page={page} />
      <section aria-label="Checks and files" className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("checklist")} tone={page.tone} span={5}><Checklist /></Panel>
            <Panel point={point("ready")} tone={page.tone} span={7}><Ready /></Panel>
            <Panel point={point("files")} tone={page.tone} span={12}><Files /></Panel>
          </PanelGrid>
        </Container>
      </section>
    </>
  );
}
