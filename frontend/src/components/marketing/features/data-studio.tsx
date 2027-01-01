import { ArrowDown, ArrowRight, CheckCircle2, HelpCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Chart } from "@/components/datastudio/chart";
import { Container } from "@/components/ds/layout";
import { PALETTES, type ChartStyle, type Palette } from "@/lib/datastudio/chart-style";
import { METHODS } from "@/lib/datastudio/engine/registry";
import { nRows } from "@/lib/datastudio/types";
import { demoChart, demoCleaningReport, demoOdds, demoRaw, demoResults, demoVersions, tableOf, type OddsRow } from "@/lib/features/demo/analysis";
import { RAW_FILE } from "@/lib/features/demo/dataset";
import { demoPrepare, EYE_REQUEST } from "@/lib/features/demo/prepare";
import { DEMO_OBJECTIVES, DEMO_PLAN } from "@/lib/features/demo/study";
import type { FeaturePage } from "@/lib/features/pages";
import { DarkBand, Panel, PanelGrid, Paper, Sheet, Stage, Tag, Visual } from "./kit";
import { Switcher } from "./switcher";

// The Data Studio page's visuals: the made-up study's file, its cleaning, its three planned analyses and their results.

const pValue = (p: number) => (p < 0.001 ? "<0.001" : p.toFixed(3));
const plain = { fontFamily: "inherit", palette: "toprot" } satisfies Partial<ChartStyle>;

// --- The result under the headline -------------------------------------------------------------------------------------------------------

const AXIS = { from: 0.4, to: 5, ticks: [0.5, 1, 2, 4] };
/** Where a ratio stands on the log axis, in percent. */
const at = (v: number) => (Math.log(v / AXIS.from) / Math.log(AXIS.to / AXIS.from)) * 100;
const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 sm:grid-cols-[12.5rem_minmax(0,1fr)_8.75rem_3rem]";

function OddsLine({ row, i }: { row: OddsRow; i: number }) {
  const from = at(row.lo), width = at(row.hi) - from, dot = at(row.or);
  return (
    <div className={`${ROW} border-t border-line pb-1.5 pt-2 sm:h-[3.25rem] sm:py-0`}>
      <span className="truncate text-[13px] font-medium">{row.label}</span>
      <span className="relative order-last col-span-2 h-6 sm:order-none sm:col-span-1 sm:h-full">
        <span className="absolute inset-y-0 border-l border-dashed border-line-strong" style={{ left: `${at(1)}%` }} />
        <span className="absolute top-1/2 -mt-px h-0.5 rounded-full bg-primary motion-safe:animate-[feature-grow_.7s_cubic-bezier(.2,.8,.2,1)_both]"
          style={{ left: `${from}%`, width: `${width}%`, transformOrigin: `${((dot - from) / width) * 100}% 50%`, animationDelay: `${150 + i * 80}ms` }} />
        <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-primary" style={{ left: `${dot}%` }} />
      </span>
      <span className="text-right text-[13px] tabular-nums"><span className="font-semibold">{row.or.toFixed(2)}</span> <span className="text-ink-muted">({row.lo.toFixed(2)} to {row.hi.toFixed(2)})</span></span>
      <span className="hidden text-right text-[13px] tabular-nums text-ink-muted sm:block">{pValue(row.p)}</span>
    </div>
  );
}

const STATUS = {
  met: { icon: CheckCircle2, ink: "text-success-ink", word: "Met" }, violated: { icon: HelpCircle, ink: "text-danger-ink", word: "Concern" },
  check: { icon: HelpCircle, ink: "text-warning-ink", word: "Check" }, info: { icon: HelpCircle, ink: "text-info-ink", word: "Note" },
} as const;

export function DataStudioHero() {
  const r = demoResults.factors(), rows = demoOdds(), roc = r.charts.find((c) => c.kind === "roc")!;
  return (
    <Stage>
      <Visual
        className="grid gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:gap-6"
        label={`A logistic regression in Data Studio, from ${r.n.used} of ${r.n.total} rows: ${rows.map((x) => `${x.label}, odds ratio ${x.or.toFixed(2)} (95% confidence interval ${x.lo.toFixed(2)} to ${x.hi.toFixed(2)})`).join("; ")}. Beside it are the assumption checks and the ROC curve.`}
      >
        <Sheet title={r.title} note={`${r.n.used} of ${r.n.total} rows used`} className="flex flex-col">
          <div className="flex flex-1 flex-col px-4 pb-4 pt-5 sm:px-6 sm:pb-6 sm:pt-6">
            <p className="text-xs font-medium text-ink-muted">Specific objective 3</p>
            <p className="mt-1 text-lg font-semibold leading-snug tracking-[-0.01em]">{DEMO_OBJECTIVES[3].research_question}</p>
            <div className="mt-auto pt-5">
              <div className={`${ROW} pb-2 text-xs font-medium text-ink-muted`}>
                <span className="sm:hidden">Term</span><span className="hidden sm:col-span-2 sm:block">Term</span>
                <span className="text-right">Odds ratio (95% CI)</span><span className="hidden text-right sm:block">p</span>
              </div>
              {rows.map((row, i) => <OddsLine key={row.label} row={row} i={i} />)}
              <div className={`${ROW} border-t border-line-strong pt-1.5`}>
                <span className="hidden sm:block" />
                <span className="relative col-span-2 h-5 text-xs tabular-nums text-ink-muted sm:col-span-1">
                  {AXIS.ticks.map((t) => <span key={t} className="absolute -translate-x-1/2" style={{ left: `${at(t)}%` }}>{t}</span>)}
                </span>
              </div>
            </div>
          </div>
        </Sheet>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 lg:gap-6">
          <Sheet title="Assumptions and diagnostics">
            <div className="space-y-2.5 px-4 py-3.5">
              {r.assumptions.map((a) => {
                const s = STATUS[a.status];
                return (
                  <p key={a.name} className="flex items-center gap-2.5 text-[13px]">
                    <s.icon className={`h-4 w-4 flex-none ${s.ink}`} /><span className="min-w-0 flex-1 truncate font-medium">{a.name}</span><span className={`flex-none text-xs font-semibold ${s.ink}`}>{s.word}</span>
                  </p>
                );
              })}
            </div>
          </Sheet>
          <Sheet title={roc.title} className="hidden sm:block">
            <div className="px-2 pb-1 pt-2 [&>svg]:mx-auto"><Chart untitled chart={roc} style={{ ...plain, width: 340, height: 226, fontSize: 12 }} /></div>
          </Sheet>
        </div>
      </Visual>
    </Stage>
  );
}

// --- The panels --------------------------------------------------------------------------------------------------------------------------

function OpensFiles() {
  const d = demoRaw();
  const files = [["Excel", ".xlsx"], ["CSV", ".csv"], ["JSON", ".json"], ["SPSS", ".sav"], ["Stata", ".dta"]];
  return (
    <Visual label={`Files from Excel, CSV, JSON, SPSS and Stata. The Stata file ${RAW_FILE} opens as ${nRows(d)} rows and ${d.variables.length} variables, each with its label. The codes keep their meaning: for sex, 1 is girl and 2 is boy.`}>
      <div className="grid grid-cols-5 gap-2 sm:gap-3">
        {files.map(([name, ext]) => (
          <div key={ext} className={`rounded-control border bg-surface px-1 py-2.5 text-center ${RAW_FILE.endsWith(ext) ? "border-teal shadow-raised" : "border-line"}`}>
            <span className="block text-[13px] font-semibold">{name}</span><span className="block font-mono text-xs text-ink-muted">{ext}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-5"><ArrowDown className="col-start-5 my-2 h-5 w-5 justify-self-center text-teal-ink" /></div>
      <Sheet title={RAW_FILE} note={`${nRows(d)} rows × ${d.variables.length} variables`}>
        {d.variables.slice(1).map((v) => (
          <div key={v.name} className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 first:border-t-0">
            <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{v.label}</span><span className="block truncate font-mono text-xs text-ink-muted">{v.name}</span></span>
            {v.valueLabels
              ? <span className="flex flex-none gap-1">{Object.entries(v.valueLabels).map(([code, word]) => <Tag key={code}><span className="font-mono text-ink-muted">{code}</span>{word}</Tag>)}</span>
              : <span className="flex-none text-xs text-ink-muted">Number</span>}
          </div>
        ))}
      </Sheet>
    </Visual>
  );
}

function CleansWithRecord() {
  const d = demoRaw(), versions = demoVersions(), col = (n: string) => d.columns[d.variables.findIndex((v) => v.name === n)];
  const id = col("child_id"), outdoors = col("time_outdoors"), sex = d.variables.find((v) => v.name === "sex")!.valueLabels!;
  const twice = id.findIndex((c, i) => i > 0 && c === id[i - 1]), coded = outdoors.indexOf(-99);
  const rows = [twice - 2, twice - 1, twice, twice + 1, coded - 1, coded];
  const cell = "px-2 py-1.5 text-right sm:px-3";
  return (
    <Visual
      className="grid items-start gap-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
      label={`The survey before cleaning: child ${id[twice]} was entered twice, and -99 stands for an answer that was not given. Beside it are the ${versions.length} saved versions: ${versions.map((v) => `${v.no}, ${v.what}`).join(" ")}`}
    >
      <Sheet title="Before cleaning" note={`${versions[0].rows} rows`}>
        <div className="font-mono text-xs tabular-nums">
          <div className="grid grid-cols-[1fr_1fr_1fr_1.5fr] border-b border-line text-ink-muted"><span className={cell}>child</span><span className={cell}>age</span><span className={cell}>sex</span><span className={cell}>outdoors</span></div>
          {rows.map((i, k) => (
            <div key={i}>
              {k === 4 && <div className="border-b border-line bg-canvas px-3 py-0.5 text-center text-ink-muted">…</div>}
              <div className={`grid grid-cols-[1fr_1fr_1fr_1.5fr] border-b border-line last:border-b-0 ${i === twice ? "bg-danger-bg text-danger-ink line-through" : ""}`}>
                <span className={cell}>{id[i]}</span><span className={cell}>{col("age")[i]}</span><span className={cell}>{sex[Number(col("sex")[i])]}</span>
                <span className={`${cell} ${outdoors[i] === -99 ? "bg-warning-bg font-semibold text-warning-ink" : ""}`}>{outdoors[i]}</span>
              </div>
            </div>
          ))}
        </div>
      </Sheet>
      <Sheet title="Versions" note={`${versions[versions.length - 1].rows} rows now`}>
        <div className="px-4 py-3.5">
          {versions.map((v, i) => (
            <div key={v.no} className="relative flex gap-3 pb-4 last:pb-0">
              {i < versions.length - 1 && <span className="absolute bottom-0 left-[11px] top-6 w-px bg-line-strong" />}
              <span className={`relative flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-semibold ${i === versions.length - 1 ? "bg-teal-ink text-white" : "border border-line-strong bg-surface text-ink-soft"}`}>{v.no}</span>
              <span className="min-w-0 pt-0.5 text-[13px] leading-snug">{v.what.split(";")[0].replace(/\.$/, "")}</span>
            </div>
          ))}
        </div>
      </Sheet>
    </Visual>
  );
}

/** One request from the words to the new column: what was asked, what it would make, and the column in the data. */
function DescribesColumn() {
  const made = demoPrepare(), total = made.counts.reduce((s, c) => s + c.n, 0), say = (x: unknown) => (x === 1 ? "Yes" : x === 0 ? "No" : "");
  const joint = <span className="flex items-center justify-center text-teal-ink"><ArrowRight className="h-5 w-5 max-lg:hidden" /><ArrowDown className="h-5 w-5 lg:hidden" /></span>;
  const cell = "flex items-center justify-end border-l border-line px-2 py-2 first:border-l-0";
  return (
    <Visual
      className="grid items-stretch gap-3 lg:grid-cols-[minmax(0,0.8fr)_1.5rem_minmax(0,1fr)_1.5rem_minmax(0,1.15fr)]"
      label={`The request "${EYE_REQUEST}". Data Studio proposes one new column, ${made.names[0]}: ${made.said.join(" ")} It shows the counts first: ${made.counts.map((c) => `${c.label} ${c.n}`).join(", ")}. Once it is added, the column stands beside the two it was made from.`}
    >
      <Sheet title="You ask" className="flex flex-col"><div className="flex flex-1 items-center px-4 py-5"><p className="w-full rounded-control border border-line-strong px-3 py-3 text-[15px] font-medium">{EYE_REQUEST}</p></div></Sheet>
      {joint}
      <Sheet title="You see what it makes" className="flex flex-col">
        <div className="flex flex-1 flex-col justify-center gap-3 px-4 py-4">
          <p className="font-mono text-[13px] font-semibold">{made.names[0]}</p>
          <p className="text-[13px] leading-snug text-ink-soft">{made.said.join(" ")}</p>
          <div className="space-y-1.5">{made.counts.map((c) => (
            <div key={c.label} className="grid grid-cols-[3rem_minmax(0,1fr)_2rem] items-center gap-2 text-[13px]"><span>{c.label}</span><span className="h-2 rounded-full bg-primary/15"><span className="block h-2 rounded-full bg-primary" style={{ width: `${(c.n / total) * 100}%` }} /></span><span className="text-right tabular-nums">{c.n}</span></div>
          ))}</div>
          <span className="self-start rounded-control bg-primary px-3 py-1.5 text-[13px] font-medium text-white">Add column</span>
        </div>
      </Sheet>
      {joint}
      <Sheet title="It joins your data" className="flex flex-col">
        <div className="grid flex-1 auto-rows-fr text-[12px]">
          <div className="grid grid-cols-[1fr_1fr_1.35fr] font-mono text-[11px] text-ink-muted"><span className={cell}>cataract_re</span><span className={cell}>cataract_le</span><span className={`${cell} bg-success-bg font-semibold text-success-ink`}>{made.names[0]}</span></div>
          {made.rows.map((r) => (
            <div key={r.n} className="grid grid-cols-[1fr_1fr_1.35fr] border-t border-line">{[r.right, r.left].map((x, i) => <span key={i} className={`${cell} ${x === null ? "bg-warning-bg" : ""}`}>{say(x)}</span>)}<span className={`${cell} font-semibold ${r.made === null ? "bg-warning-bg" : "bg-success-bg/50"}`}>{say(r.made)}</span></div>
          ))}
        </div>
      </Sheet>
    </Visual>
  );
}

/** Each planned analysis on one line: the objective, the method the protocol names, and its answer drawn small. */
function PlannedAnalyses() {
  const freq = tableOf(demoResults.prevalence(), /^Frequencies/), yes = freq.rows.find((r) => r[0] === "Yes")!, share = freq.num(yes, "Percent");
  const test = tableOf(demoResults.sexes(), /^Independent-samples t-test/), welch = test.rows[0];
  const means = demoChart({ kind: "means", y: "refractive_error", group: "sex" }), groups = means.kind === "means" ? means.groups : [];
  const lo = Math.min(...groups.map((g) => g.lo)), hi = Math.max(...groups.map((g) => g.hi)), x = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const odds = demoOdds(), top = odds.reduce((a, b) => (b.or > a.or ? b : a));
  const answers: { said: string; sub: string; drawn: ReactNode }[] = [
    { said: `${share.toFixed(1)}% have myopia`, sub: `${freq.num(yes, "Frequency")} of ${demoResults.prevalence().n.used} children`, drawn: <div className="h-3 overflow-hidden rounded-full bg-primary/15"><div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} /></div> },
    {
      said: `p = ${pValue(test.num(welch, "p"))}`, sub: `Mean difference ${test.num(welch, "Mean difference").toFixed(2)} dioptres`,
      drawn: <div className="space-y-2">{groups.map((g) => (
        <div key={g.label} className="flex items-center gap-2 text-xs text-ink-muted"><span className="w-7">{g.label}</span>
          <span className="relative h-2.5 flex-1"><span className="absolute top-1/2 -mt-px h-0.5 rounded-full bg-primary" style={{ left: `${x(g.lo)}%`, width: `${x(g.hi) - x(g.lo)}%` }} /><span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" style={{ left: `${x(g.mean)}%` }} /></span>
        </div>
      ))}</div>,
    },
    {
      said: `Odds ratio ${top.or.toFixed(2)}`, sub: `${top.label} (${top.lo.toFixed(2)} to ${top.hi.toFixed(2)})`,
      drawn: <div className="relative space-y-1"><span className="absolute inset-y-0 border-l border-dashed border-line-strong" style={{ left: `${at(1)}%` }} />{odds.map((o) => (
        <span key={o.label} className="relative block h-1.5"><span className="absolute top-1/2 -mt-px h-0.5 rounded-full bg-primary" style={{ left: `${at(o.lo)}%`, width: `${at(o.hi) - at(o.lo)}%` }} /><span className="absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 bg-primary" style={{ left: `${at(o.or)}%` }} /></span>
      ))}</div>,
    },
  ];
  return (
    <Visual label={`The three analyses planned in the protocol, each under its objective and each done: ${DEMO_PLAN.map((p, i) => `${DEMO_OBJECTIVES[i + 1].description}, ${p.method}, ${answers[i].said}`).join("; ")}.`}>
      <Sheet title="Planned analyses" note="From protocol version 1">
        {DEMO_PLAN.map((p, i) => (
          <div key={p.objective_ref} className="grid items-center gap-x-8 gap-y-3 border-t border-line px-4 py-4 first:border-t-0 sm:px-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)] lg:py-5">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs font-medium text-ink-muted"><CheckCircle2 className="h-4 w-4 text-success-ink" />Specific objective {i + 1}</p>
              <p className="mt-1 text-[15px] font-semibold leading-snug">{DEMO_OBJECTIVES[i + 1].description}</p>
            </div>
            <div className="min-w-0 max-lg:hidden">
              <p className="text-[13px] font-medium">{p.method}</p>
              <p className="mt-1 truncate font-mono text-xs text-ink-muted">{[p.outcome, p.exposure].filter(Boolean).join(" by ")}</p>
            </div>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,9rem)] items-center gap-4">
              <div className="min-w-0"><p className="text-[15px] font-semibold tabular-nums">{answers[i].said}</p><p className="text-xs leading-snug text-ink-muted">{answers[i].sub}</p></div>
              {answers[i].drawn}
            </div>
          </div>
        ))}
      </Sheet>
    </Visual>
  );
}

function ExplainsItself() {
  const r = demoResults.sexes(), report = demoCleaningReport();
  return (
    <Visual label={`Text Data Studio writes for the methods section. On cleaning: ${report.slice(1).join(" ")} On the analysis: ${r.methodsText}`}>
      <Paper className="px-6 py-7">
        <p className="text-xl font-bold">Data analysis</p>
        <p className="mt-3">{report.slice(1, 3).join(" ")} {report[3].split("; ")[0]}.</p>
        <p className="mt-3">{r.methodsText.split(". ").slice(0, 1).join(". ")}.</p>
        <p className="mt-4 flex flex-wrap gap-2 font-sans"><Tag tone="good">{r.n.used} rows used</Tag><Tag>{r.n.excluded} left out</Tag><Tag>Data version {demoVersions().length}</Tag></p>
      </Paper>
    </Visual>
  );
}

const SHOWN: { id: Palette; name: string }[] = [{ id: "okabe_ito", name: "Colour-blind safe" }, { id: "grayscale", name: "Greyscale" }, { id: "viridis", name: "Viridis" }];

export function ReportCharts() {
  const charts = [
    { name: "Myopia by age group", chart: demoChart({ kind: "bar", x: "age_group", group: "myopia", stat: "count" }), key: ["No", "Yes"], y: "Children" },
    { name: "Refractive error by age group", chart: demoChart({ kind: "box", y: "refractive_error", group: "age_group" }), key: [], y: "Dioptres" },
  ];
  return (
    <Switcher
      label="Chart colours"
      panes={SHOWN.map((p) => ({
        id: p.id,
        label: <><span aria-hidden="true" className="flex">{PALETTES[p.id].colors.slice(0, 4).map((c) => <span key={c} className="-ml-1 h-3.5 w-3.5 rounded-full border border-white first:ml-0" style={{ background: c }} />)}</span>{p.name}</>,
        pane: (
          <Visual className="grid gap-4 sm:grid-cols-2" label={`Two charts in the ${p.name.toLowerCase()} palette: ${charts.map((c) => c.name).join(", ")}.`}>
            {charts.map((c) => (
              <Sheet
                key={c.name} title={c.name}
                note={c.key.length ? <span className="flex gap-2.5">{c.key.map((k, i) => <span key={k} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: PALETTES[p.id].colors[i] }} />{k}</span>)}</span> : undefined}
              >
                <div className="px-2 pb-1 [&>svg]:mx-auto"><Chart untitled chart={c.chart} style={{ ...plain, palette: p.id, width: 280, height: 300, fontSize: 13, showLegend: false, yLabel: c.y }} /></div>
              </Sheet>
            ))}
          </Visual>
        ),
      }))}
    />
  );
}

// --- The 40 methods, by the app's own groups ---------------------------------------------------------------------------------------------

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const dots = (points: [number, number][], r = 2.2) => points.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="currentColor" />);
/** A plain drawing for each group of methods. These stand for the kind of chart; they show no data. */
const GLYPHS: Record<string, ReactNode> = {
  Describe: <g fill="currentColor">{[8, 18, 31, 40, 32, 19, 9].map((h, i) => <rect key={i} x={7 + i * 12} y={50 - h} width={10} height={h} rx={1} opacity={0.35 + h / 62} />)}</g>,
  Categorical: <g {...line}><rect x={18} y={8} width={60} height={42} rx={2} /><path d="M48 8v42M18 29h60" /><rect x={18} y={8} width={30} height={21} fill="currentColor" opacity={0.75} stroke="none" /><rect x={48} y={29} width={30} height={21} fill="currentColor" opacity={0.4} stroke="none" /></g>,
  "Compare groups": <g {...line}><path d="M30 5v9M30 36v10M66 13v8M66 42v8" /><rect x={20} y={14} width={20} height={22} rx={1} /><rect x={56} y={21} width={20} height={21} rx={1} /><path d="M20 24h20M56 33h20" strokeWidth={3} /></g>,
  Relationships: <g>{dots([[14, 44], [22, 38], [27, 45], [35, 34], [41, 37], [47, 27], [55, 30], [61, 20], [69, 23], [76, 12], [84, 15]])}</g>,
  Regression: <g><path d="M8 47 88 9" {...line} strokeWidth={2.5} /><g opacity={0.6}>{dots([[16, 36], [24, 46], [34, 28], [44, 38], [54, 18], [64, 27], [76, 9], [84, 19]])}</g></g>,
  Epidemiology: <g {...line}><path d="M42 5v46" strokeDasharray="3 4" opacity={0.6} /><path d="M22 14h32M46 28h34M30 42h36" /><g fill="currentColor" stroke="none"><rect x={34} y={10.5} width={7} height={7} /><rect x={59} y={24.5} width={7} height={7} /><rect x={44} y={38.5} width={7} height={7} /></g></g>,
  Diagnostic: <g {...line}><path d="M18 6v44h60" opacity={0.6} /><path d="M18 50 78 8" strokeDasharray="3 4" opacity={0.6} /><path d="M18 50C20 26 32 12 78 8" strokeWidth={2.5} /></g>,
  Reliability: <g {...line}><path d="M8 28h80" /><path d="M8 11h80M8 45h80" strokeDasharray="4 4" opacity={0.6} /><g stroke="none">{dots([[17, 24], [26, 34], [34, 20], [43, 31], [52, 26], [61, 36], [70, 21], [80, 30]])}</g></g>,
  Survival: <g {...line} strokeWidth={2.25}><path d="M10 8h14v6h12v5h16v7h14v5h20" /><path d="M10 8h8v10h12v10h12v9h16v8h28" opacity={0.55} /></g>,
  Multivariate: <g {...line}><path d="M12 28h72M48 4v48" opacity={0.4} /><path d="M48 28 76 12M48 28l30 6M48 28 30 8M70 11l6 1-2 6M72 29l6 5-7 4M29 15l1-7 7 2" /></g>,
  "Evidence synthesis": <g {...line}><path d="M46 4v48" strokeDasharray="3 4" opacity={0.6} /><path d="M22 11h36M30 22h30M36 33h34" opacity={0.75} /><path d="M34 45 47 40l13 5-13 5z" fill="currentColor" /></g>,
};

function Methods({ page }: { page: FeaturePage }) {
  const point = page.does.find((d) => d.id === "methods")!, groups = [...new Set(METHODS.map((m) => m.category))];
  return (
    <DarkBand labelledBy="methods-title">
      <Container>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-frame border border-white/15 bg-white/15 lg:grid-cols-4">
          <li className="col-span-2 flex flex-col justify-end bg-navy p-5 sm:p-6 lg:col-span-1">
            <h2 id="methods-title" className="text-2xl font-semibold leading-tight tracking-[-0.015em]">{point.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/75">{point.text}</p>
          </li>
          {groups.map((g, i) => {
            const inside = METHODS.filter((m) => m.category === g);
            return (
              <li key={g} className={`bg-navy p-5 sm:p-6 ${i === groups.length - 1 ? "max-lg:col-span-2" : ""}`}>
                <svg viewBox="0 0 96 56" aria-hidden="true" className="h-14 w-24 text-[color:var(--toprot-logo-pages-on-dark)]">{GLYPHS[g]}</svg>
                <h3 className="mt-4 text-[15px] font-semibold">{g}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-white/70 max-sm:hidden">{inside.slice(0, 3).map((m) => m.label.replace(/ \(.*\)$/, "")).join(", ")}{inside.length > 3 && ` and ${inside.length - 3} more`}</p>
                <p className="mt-0.5 text-[13px] text-white/70 sm:hidden">{inside.length} {inside.length === 1 ? "method" : "methods"}</p>
              </li>
            );
          })}
        </ul>
      </Container>
    </DarkBand>
  );
}

export function DataStudioPanels({ page }: { page: FeaturePage }) {
  const point = (id: string) => page.does.find((d) => d.id === id)!;
  return (
    <>
      <section aria-label={`What ${page.name} does`} className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("files")} tone={page.tone} span={5}><OpensFiles /></Panel>
            <Panel point={point("versions")} tone={page.tone} span={7}><CleansWithRecord /></Panel>
            <Panel id="prepare" point={point("prepare")} tone={page.tone} span={12}><DescribesColumn /></Panel>
            <Panel point={point("planned")} tone={page.tone} span={12}><PlannedAnalyses /></Panel>
          </PanelGrid>
        </Container>
      </section>
      <Methods page={page} />
      <section aria-label="Results and charts" className="section-y">
        <Container>
          <PanelGrid>
            <Panel point={point("charts")} tone={page.tone} span={7}><ReportCharts /></Panel>
            <Panel point={point("results")} tone={page.tone} span={5}><ExplainsItself /></Panel>
          </PanelGrid>
        </Container>
      </section>
    </>
  );
}
