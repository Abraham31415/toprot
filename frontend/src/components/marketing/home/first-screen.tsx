import { BarChart3, Check, ClipboardList, GraduationCap, Newspaper, Play, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Chart } from "@/components/datastudio/chart";
import { ButtonLink } from "@/components/ds/button";
import { Container } from "@/components/ds/layout";
import { DocText } from "@/components/marketing/features/doc";
import { START } from "@/components/marketing/study-fit";
import type { ChartData } from "@/lib/datastudio/engine/common";
import { ANSWERS, DESIGNS, FINDINGS, JOURNAL, METHOD, METHODOLOGY, OBJECTIVES, PLANNED, REPORTED, RESULTS, SIZE, VARIABLE, type CarriedTable, type Odds } from "@/lib/features/demo/carried";
import { DATABASES, NUMBERS } from "@/lib/features/numbers";
import type { DocNode } from "@/lib/writing/doc";
import { Carry, type CarriedPage, type CarriedPart } from "./carry";
import { ARRIVES, MARKED, THREAD, WRITTEN } from "./motion";
import { TryNow } from "./try-now";
import { Words } from "./words";

// The top of the homepage: what ToProt does in one sentence, three of its tools ready to use, its numbers, and one made-up study whose
// protocol is followed, part by part, through four of its screens. The words and results come from lib/features/demo/carried.ts, the
// numbers from lib/features/numbers.ts, and both are held to the app's own code by lib/features/__tests__/first-screen.test.ts.

const GROUND = {
  backgroundImage: [
    "radial-gradient(46rem 30rem at 92% -6%, color-mix(in oklab, var(--color-primary) 55%, transparent), transparent 72%)",
    "radial-gradient(44rem 26rem at 4% 108%, color-mix(in oklab, var(--color-teal) 34%, transparent), transparent 72%)",
    "linear-gradient(rgb(255 255 255 / 0.05) 1px, transparent 1px)",
    "linear-gradient(90deg, rgb(255 255 255 / 0.05) 1px, transparent 1px)",
  ].join(", "),
  backgroundSize: "auto, auto, 32px 32px, 32px 32px",
};

const PAPER = "font-[Times_New_Roman,Times,serif]";
const icon = (Icon: LucideIcon) => <Icon className="h-4 w-4 flex-none text-teal-ink max-md:ml-0.5" strokeWidth={1.9} aria-hidden="true" />;
const HEADS = [{ icon: icon(ClipboardList), name: "Protocol" }, { icon: icon(BarChart3), name: "Data Studio" }, { icon: icon(GraduationCap), name: "Dissertation" }, { icon: icon(Newspaper), name: "Manuscript" }];

/** The place of a block in the order they arrive on their page (motion.ts). */
const nth = (n: number) => ({ "--n": n }) as CSSProperties;
const Hit = ({ children, counts }: { children: ReactNode; counts?: boolean }) => <span data-counts={counts ? "" : undefined} className={`px-1 ${MARKED}`}>{children}</span>;

/** A line of Data Studio's list: what was planned, what it is of, and how it stands, with how it stood before while the page is at work. */
const STATE = "rounded-full py-0.5 text-xs font-medium [grid-area:1/1]";
const Planned = ({ method, on, state = "Done", before }: { method: string; on: string; state?: string; before?: string }) => (
  <p className={`flex items-start justify-between gap-2 text-[13px] leading-snug ${ARRIVES}`}>
    <span className="min-w-0"><Words at="max-md:whitespace-nowrap lg:whitespace-nowrap">{method}</Words><span className="block text-xs text-ink-muted">{on}</span></span>
    <span className="grid flex-none justify-items-end">
      {before && <span className={`invisible bg-surface-soft px-2 text-ink-soft motion-safe:in-data-on:animate-[home-holds_calc(var(--at)+.95s)] md:max-lg:hidden ${STATE}`}>{before}</span>}
      <span className={`inline-flex items-center gap-1 bg-success-bg px-1.5 text-success-ink motion-safe:in-data-on:animate-[home-pops_.3s_ease-out_calc(var(--at)+.95s)_backwards] lg:pr-2 ${STATE}`}><Check className="h-3 w-3" strokeWidth={3} /><span className="md:max-lg:hidden">{state}</span></span>
    </span>
  </p>
);

/** Odds ratios on their own scale, with the variable the study is about marked. Each interval grows out of its estimate. */
const SPREADS = "origin-center [transform-box:fill-box] motion-safe:in-data-on:animate-[feature-grow_.6s_ease-out_calc(var(--at)+.3s)_backwards]";
function OddsChart({ rows, marked }: { rows: Odds["rows"]; marked: string }) {
  const x = (v: number) => 104 + 120 * (Math.log(v / 0.4) / Math.log(4.6 / 0.4)), y = (i: number) => 16 + i * 29, foot = y(rows.length) - 12;
  return (
    <svg viewBox="0 0 232 176" className="w-full max-w-[232px] text-[11px]">
      {[0.5, 1, 2, 4].map((t) => <g key={t}><line x1={x(t)} x2={x(t)} y1={2} y2={foot} className={t === 1 ? "stroke-ink-muted" : "stroke-line"} strokeDasharray={t === 1 ? "3 3" : undefined} /><text x={x(t)} y={foot + 14} textAnchor="middle" className="fill-ink-muted">{t}</text></g>)}
      {rows.map((r, i) => {
        const on = r.label.startsWith(marked);
        return (
          <g key={r.label} className={on ? "fill-teal-ink stroke-teal-ink" : "fill-primary stroke-primary"}>
            {on && <rect x="0" y={y(i) - 13} width="232" height="26" rx="4" className="fill-teal/15 stroke-none" />}
            <text x="4" y={y(i) + 4} className={`fill-ink stroke-none ${on ? "font-semibold" : ""}`}>{r.label.replace(/ \(.*\)/, "")}</text>
            <line x1={x(r.lo)} x2={x(r.hi)} y1={y(i)} y2={y(i)} strokeWidth="2" className={SPREADS} /><rect x={x(r.or) - 4} y={y(i) - 4} width="8" height="8" stroke="none" />
          </g>
        );
      })}
    </svg>
  );
}

const STYLE = { fontFamily: "inherit", palette: "toprot", width: 232, height: 176, fontSize: 11, showLegend: false } as const;
/** Bars rise from their axis, and a box plot opens from its middle. */
const RISES = "[&>svg>g>:is(rect,g[stroke])]:[transform-box:fill-box] [&>svg>g>rect]:origin-bottom [&>svg>g>g[stroke]]:origin-center motion-safe:in-data-on:[&>svg>g>:is(rect,g[stroke])]:animate-[home-grows_.6s_ease-out_calc(var(--at)+.3s)_backwards]";
const Drawn = ({ chart }: { chart: ChartData | Odds }) => <div style={nth(1)} className={`mt-1.5 [&>svg]:mx-auto ${ARRIVES} ${chart.kind === "odds" ? "" : RISES}`}>{chart.kind === "odds" ? <OddsChart rows={chart.rows} marked={VARIABLE.name} /> : <Chart untitled chart={chart} style={STYLE} />}</div>;
/** The figures to follow. On a narrow page their name takes a second line, or they stand one under the other; a figure is never split. */
const Figures = ({ name, of }: { name?: string; of: { label: string; value: string }[] }) => (
  <p style={nth(8)} className={`mt-1.5 flex justify-between gap-2 border-t border-line pt-1.5 text-[13px] leading-snug tabular-nums lg:max-xl:text-xs ${ARRIVES}`}>
    <span>{name ?? of[0].label}</span>
    <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">{of.map((f) => <span key={f.label} className="whitespace-nowrap">{name && `${f.label} `}<Hit counts>{f.value}</Hit></span>)}</span>
  </p>
);

/** A chart small enough to stand beside its analysis in a list. */
function Thumb({ chart }: { chart: ChartData | Odds }) {
  const y = (v: number) => 21 - v * 7, x = (v: number) => 4 + 44 * (Math.log(v / 0.4) / Math.log(4.6 / 0.4));
  return (
    <svg viewBox="0 0 52 42" className="h-[42px] w-[52px] flex-none rounded-[4px] bg-canvas fill-primary stroke-none md:max-lg:hidden">
      {chart.kind === "bar" && chart.series[0].values.map((v, i) => { const h = (Number(v) / 323) * 32; return <rect key={i} x={9 + i * 19} y={38 - h} width="15" height={h} />; })}
      {chart.kind === "box" && chart.groups.map((g, i) => <g key={g.label} transform={`translate(${16 + i * 20} 0)`} className="stroke-ink"><path d={`M0 ${y(g.whiskerLo)}V${y(g.whiskerHi)}`} /><rect x="-6.5" y={y(g.q3)} width="13" height={y(g.q1) - y(g.q3)} className={i ? "fill-teal/60" : "fill-primary/50"} /><path d={`M-6.5 ${y(g.median)}h13`} strokeWidth="1.8" /></g>)}
      {chart.kind === "odds" && <><path d={`M${x(1)} 2V40`} className="stroke-ink-muted" strokeDasharray="2 2" />{chart.rows.map((r, i) => <g key={r.label}><path d={`M${x(r.lo)} ${7 + i * 7}H${x(r.hi)}`} className="stroke-primary" /><rect x={x(r.or) - 2} y={5 + i * 7} width="4" height="4" /></g>)}</>}
    </svg>
  );
}
const Plan = () => <ul className="mt-3 space-y-2.5">{PLANNED.map((p, i) => <li key={p.method} style={nth(3 + i * 3)} className={`flex items-center gap-2.5 border-t border-line pt-2.5 text-[13px] leading-snug ${ARRIVES}`}><Thumb chart={ANSWERS[i].chart} /><span className="min-w-0"><Words>{p.method}</Words><span className="block text-xs text-ink-muted">{p.on}</span></span></li>)}</ul>;

/** One dot for each child in the data, twenty to a row, with the last few hollow: the records with a value missing. */
function Children({ all, complete }: { all: number; complete: number }) {
  const at = (n: number) => ({ cx: (n % 20) * 11.5 + 6, cy: Math.floor(n / 20) * 8 + 4 }), full = Math.floor(complete / 20);
  return (
    <svg viewBox="0 0 231 176" className={`mx-auto mt-2 w-full max-w-[232px] ${WRITTEN}`}>
      <pattern id="children" width="11.5" height="8" patternUnits="userSpaceOnUse"><circle cx="6" cy="4" r="2.7" className="fill-teal" /></pattern>
      <rect width="230" height={full * 8} fill="url(#children)" />
      {Array.from({ length: all - full * 20 }, (_, i) => full * 20 + i).map((n) => <circle key={n} {...at(n)} r={n < complete ? 2.7 : 2.2} className={n < complete ? "fill-teal" : "fill-none stroke-ink-muted"} />)}
    </svg>
  );
}

/** A table as both documents hold it, with the figures to follow marked. Its rows arrive one by one. One column gives way on the narrowest pages. */
const PaperTable = ({ title, columns, rows, spare = 2, hits = [], from = 0 }: CarriedTable & { hits?: string[]; from?: number }) => (
  <div style={nth(from)} className={`mt-3.5 first:mt-0 ${PAPER} ${ARRIVES}`}>
    <p className="text-[13px] font-bold leading-snug"><Words>{title}</Words></p>
    <table className={`mt-1.5 w-full border-collapse text-left text-[13px] leading-snug tabular-nums [&_td]:border [&_td]:border-line-strong [&_td]:px-1.5 [&_td]:py-1 [&_tr:first-child]:bg-canvas [&_tr:first-child]:font-bold ${spare === 2 ? "md:max-lg:[&_td:nth-child(2)]:hidden" : "md:max-lg:[&_td:nth-child(3)]:hidden"}`}>
      <tbody>{[columns, ...rows].map((r, i) => <tr key={r[0]} style={nth(from + 1 + i)} className={ARRIVES}>{r.map((c, k) => <td key={k}>{hits.includes(c) ? <Hit>{c}</Hit> : c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);
const told = (t: CarriedTable) => `${t.title}: ${t.rows.map((r) => r.join(" ")).join("; ")}`;

/** Text both documents take from the protocol, laid out as they lay it out. */
const FromProtocol = ({ nodes }: { nodes: DocNode[] }) => <div className={`text-[13px] leading-snug ${PAPER} ${WRITTEN}`}><DocText nodes={nodes} /></div>;

const Limit = ({ label, have, limit }: { label: string; have: number; limit: number }) => (
  <div className="mt-2">
    <p className="flex justify-between gap-2 text-ink-soft"><span className="truncate">{label}</span><span className="whitespace-nowrap tabular-nums md:max-lg:hidden">{have.toLocaleString("en-GB")} of {limit.toLocaleString("en-GB")}</span></p>
    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-soft"><span className="block h-full origin-left rounded-full bg-teal motion-safe:in-data-on:animate-[feature-grow_.6s_ease-out_calc(var(--at)+.55s)_backwards]" style={{ width: `${(have / limit) * 100}%` }} /></span>
  </div>
);
const Checked = ({ name, at = "", children }: { name: string; at?: string; children: ReactNode }) => (
  <div style={nth(6)} className={`mt-3.5 border-t border-line pt-3 text-xs ${at} ${ARRIVES}`}>
    <p className="flex items-center justify-between gap-2 font-medium"><span className="truncate">{name}</span><Check className="h-3.5 w-3.5 flex-none text-success-ink motion-safe:in-data-on:animate-[home-pops_.3s_ease-out_calc(var(--at)+1.05s)_backwards]" strokeWidth={3} /></p>
    {children}
  </div>
);
/** On a phone the tables leave no room for the journal's limits. */
const JournalCheck = () => <Checked name={JOURNAL.name} at="max-md:hidden">{JOURNAL.limits.map((l) => <Limit key={l.label} {...l} />)}</Checked>;
const ItemCheck = ({ item }: { item: { key: string; topic: string } }) => <Checked name={`${REPORTED.name}, item ${item.key}`}><p className="mt-1.5 leading-snug text-ink-soft">{item.topic}</p></Checked>;

/** An objective: the analysis planned for it, its result in Data Studio, and its tables in the dissertation and the article. */
function objective(i: number): CarriedPart {
  const o = OBJECTIVES[i], { chart, name, figures, tables } = ANSWERS[i], after = OBJECTIVES[i + 1], hits = figures.map((f) => f.value.replace("%", "")), said = (name ? `${name}: ` : "") + figures.map((f) => `${f.label} ${f.value}`).join(", ");
  return {
    section: "Objectives", short: `Objective ${i + 1}`, field: o.name, words: o.text,
    pages: [
      { where: "Planned analyses", before: `${o.short}: `, paper: false, result: `${PLANNED[i].method} ${PLANNED[i].on}, done. ${said}`, rest: <><Planned {...PLANNED[i]} before="Not run" /><Drawn chart={chart} /><Figures name={name} of={figures} /></> },
      { where: FINDINGS, before: `${o.name}: `, paper: true, result: tables.map(told).join(". "), rest: <>{tables.map((t, k) => <PaperTable key={t.title} {...t} hits={hits} from={k * (tables[0].rows.length + 2)} />)}{after && <p style={nth(9)} className={`mt-4 text-balance text-[15px] font-bold leading-snug ${PAPER} ${ARRIVES}`}>{after.name}: {after.text}</p>}{!i && <div className="mt-2"><PaperTable {...ANSWERS[1].tables[0]} from={10} /></div>}</> },
      { where: RESULTS, before: `${o.name}: `, paper: true, result: `${told(tables[0])}. Within the limits of ${JOURNAL.name}`, rest: <><PaperTable {...tables[0]} hits={hits} /><JournalCheck /></> },
    ],
  };
}

const inMethods = (where: string, part: { heading: string; before: string; words: string; after: string; nodes: DocNode[]; short: number }, check?: { key: string; topic: string }): CarriedPage => ({
  where, heading: part.heading, before: part.before, words: part.words, after: part.after, paper: true, result: check ? `${REPORTED.name} item ${check.key} reported` : "From the protocol", rest: <><FromProtocol nodes={check ? part.nodes.slice(0, part.short) : part.nodes} />{check && <ItemCheck item={check} />}</>,
});

const [exposure, unit] = [VARIABLE.name, VARIABLE.listed.slice(VARIABLE.name.length)], [recruits, participants] = SIZE.sentence.split(String(SIZE.recruit));
const LISTED = { heading: VARIABLE.heading, before: "", words: exposure, after: unit, nodes: VARIABLE.after, short: 3 };
const [compares, ends] = METHOD.sentence.split(METHOD.test);
const TESTED = { heading: METHOD.heading, before: compares, words: METHOD.test, after: ends, nodes: METHOD.after, short: 1 };
const SIZED = { heading: SIZE.heading, before: recruits, words: String(SIZE.recruit), after: participants, nodes: SIZE.after, short: 2 };
const share = `${SIZE.complete} (${Math.round((SIZE.complete / SIZE.rows) * 100)}%)`;

const PARTS: CarriedPart[] = [
  ...OBJECTIVES.map((_, i) => objective(i)),
  {
    section: "Variables", short: "Variables", field: "Variable", words: VARIABLE.name,
    pages: [
      {
        where: "Variables", heading: VARIABLE.role, before: "", after: " (hours a day)", paper: false, result: `${VARIABLE.linked} of ${VARIABLE.linked} protocol variables linked. Mean ${VARIABLE.mean}, SD ${VARIABLE.sd}`,
        rest: <><Planned method="Protocol variables" on={`${VARIABLE.linked} of ${VARIABLE.linked} linked to this dataset`} state="Linked" /><Drawn chart={VARIABLE.chart} /><Figures of={[{ label: "Mean (SD)", value: `${VARIABLE.mean} (${VARIABLE.sd})` }]} /></>,
      },
      inMethods(METHODOLOGY.dissertation, LISTED), inMethods(METHODOLOGY.article, LISTED, REPORTED.variables),
    ],
  },
  {
    section: "Statistical plan", short: "Analysis", field: "Planned analysis", note: `for objective ${METHOD.objective}`, words: METHOD.name,
    pages: [
      {
        where: "Planned analyses", before: "", after: ` ${PLANNED[1].on}`, paper: false, result: `${PLANNED.length} of ${PLANNED.length} planned analyses done`,
        rest: <><Planned method="Planned analyses" on={`${PLANNED.length} of ${PLANNED.length} done`} /><Plan /></>,
      },
      inMethods(METHODOLOGY.dissertation, TESTED), inMethods(METHODOLOGY.article, TESTED, REPORTED.method),
    ],
  },
  {
    section: "Sample size", short: "Sample size", field: "Sample size", note: `${SIZE.needed} and ${SIZE.spare} spare`, words: `${SIZE.recruit} participants`,
    pages: [
      {
        where: "Quality profile", before: "", words: String(SIZE.rows), after: " rows", paper: false, result: `As many as planned. Complete rows ${share}`,
        rest: <><Planned method="Planned number of records" on="One dot for each child" state="Reached" /><Children all={SIZE.rows} complete={SIZE.complete} /><Figures of={[{ label: "Complete rows", value: share }]} /></>,
      },
      inMethods(METHODOLOGY.dissertation, SIZED), inMethods(METHODOLOGY.article, SIZED, REPORTED.size),
    ],
  },
];

// These links are not fetched ahead (prefetch={false}): most visitors never open them, and many are on phones with little data.
const COUNTS = [
  { n: NUMBERS.designs, unit: "study designs", href: "/features/protocol-builder" },
  { n: NUMBERS.methods, unit: "statistical methods", href: "/features/data-studio" },
  { n: NUMBERS.styles, unit: "citation styles", href: "/citations" },
  { n: NUMBERS.journals, unit: "target journals", href: "/features/manuscript-builder" },
];

/**
 * The headline breaks where its two sentences do, so its letters follow the width they have. The numbers are the widths of its lines in
 * letter heights: "Enter your study once." is 10.23 (phones, where the second sentence takes two lines) and the whole second sentence 16.5.
 */
const FITTED = "!text-[length:min(2.25rem,100cqw/10.35)] sm:!text-[length:min(2.875rem,100cqw/16.7)]";

export function FirstScreen() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-navy text-white [--color-focus:white]" style={GROUND}>
      <Container className="pt-6 sm:pt-9">
        <div className="grid gap-x-12 gap-y-5 sm:gap-y-7 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_27.5rem]">
          <div className="@container">
            <h1 id="hero-title" className={`type-hero !text-white ${FITTED} lg:!text-[2.875rem] xl:!text-[3.5rem]`}>
              Enter your study <span className="relative whitespace-nowrap">once<span aria-hidden="true" className={`absolute inset-x-0 -bottom-[0.02em] h-[0.09em] origin-left rounded-full motion-safe:animate-[feature-grow_.35s_linear_.2s_both] ${THREAD}`} /></span>. <br />Carry it from protocol to&nbsp;publication.
            </h1>
            <p className="type-lead mt-3.5 max-w-xl !text-white/80 lg:mt-5">One workspace where health researchers and students plan, collect, analyse and write.</p>
            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 lg:mt-7">
              <ButtonLink href={START.href} size="lg" className="!shadow-[0_10px_28px_-8px_var(--color-primary)] max-sm:px-5">{START.label}</ButtonLink>
              <a href="#demo" className="inline-flex min-h-11 items-center gap-2.5 text-[15px] font-medium hover:underline"><span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/40"><Play className="h-3.5 w-3.5 translate-x-px fill-current" aria-hidden="true" /></span><span className="max-sm:hidden">Watch one study go through</span><span className="sm:hidden">Watch it work</span></a>
            </div>
          </div>
          <TryNow designs={DESIGNS} databases={NUMBERS.databases} freeTools={NUMBERS.freeTools} />
        </div>
        <ul className="mb-4 mt-6 grid grid-cols-4 gap-x-3 md:gap-x-4 lg:mt-8 lg:gap-x-8">
          {COUNTS.map((c) => (
            <li key={c.unit}><Link href={c.href} prefetch={false} className="group block">
              <span className="block text-xl font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[1.75rem] lg:text-[2rem]">{c.n.toLocaleString("en-GB")}</span>
              <span className="mt-1.5 block text-xs leading-4 text-white/75 max-sm:w-min group-hover:text-white group-hover:underline sm:text-sm">{c.unit}</span>
            </Link></li>
          ))}
        </ul>
        <Carry heads={HEADS} parts={PARTS} start={START.href} />
      </Container>
      <div className="border-t border-white/12 bg-black/10">
        <Container className="flex flex-wrap items-baseline gap-x-5 gap-y-2 py-4 text-[13px] text-white/70">
          <span>Searches</span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm font-semibold text-white">{DATABASES.map((d) => <li key={d}>{d}</li>)}</ul>
          <span>and links to Global Index Medicus, African Index Medicus and AJOL</span>
        </Container>
      </div>
    </section>
  );
}
