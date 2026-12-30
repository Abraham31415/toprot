"use client";

import Link from "next/link";
import { useId, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ArrowRight, Calculator, ChevronDown, ClipboardList, Search } from "lucide-react";
import { browserStorage, writeDraft } from "@/lib/tools/draft";
import type { Field } from "@/lib/tools/types";
import { AT_ONCE } from "./motion";

// Three things a visitor can do on the first screen, each with one of the app's own tools: search the literature for their topic, work out
// a sample size, and see what a protocol for their design holds. The search and the design are plain forms, so they work before this code has loaded.

export type DesignChoice = { name: string; design: string; sections: number; questions: number; asks: string[] };

const TOOLS = [
  { id: "papers", name: "Find papers", icon: Search, note: "No account needed" },
  { id: "size", name: "Sample size", icon: Calculator, note: "No account needed" },
  { id: "design", name: "Protocol", icon: ClipboardList, note: "Free account" },
] as const;

/** Searches offered under the box. */
export const EXAMPLES = ["Malaria in pregnancy", "Myopia in children", "HIV care"];
export const searchHref = (keywords: string) => `/literature?${new URLSearchParams({ source: "all", keywords })}`;

const LABEL = "text-sm font-medium";
/** A pane's question. On a phone, where the card has no heading, what the tool needs stands beside it. */
const Ask = ({ id, note, children }: { id: string; note: string; children: string }) => <p className="flex items-baseline justify-between gap-3"><label htmlFor={id} className={LABEL}>{children}</label><span className="text-[13px] text-ink-muted sm:hidden">{note}</span></p>;
const BOX = "h-12 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3.5 text-base text-ink placeholder:text-ink-muted hover:border-ink-muted";
const BUTTON = "inline-flex h-12 flex-none items-center justify-center rounded-control bg-navy px-5 text-[15px] font-medium text-white transition-colors hover:bg-ink-soft";

function FindPapers() {
  return (
    <form action="/literature" method="get" role="search" aria-label="Literature">
      <input type="hidden" name="source" value="all" />
      <Ask id="try-topic" note={TOOLS[0].note}>What are you studying?</Ask>
      <div className="mt-2 flex gap-2">
        <input id="try-topic" name="keywords" type="search" required maxLength={300} autoComplete="off" enterKeyHint="search" placeholder="Your topic" className={BOX} />
        <button type="submit" className={BUTTON}>Search</button>
      </div>
      <p className="mt-2.5 text-[13px] leading-5 text-ink-muted">PubMed, Europe PMC and OpenAlex in one search.</p>
      <p className="mt-2 flex gap-1.5 whitespace-nowrap text-[13px]"><span className="sr-only">Examples:</span>
        {EXAMPLES.map((e, i) => <a key={e} href={searchHref(e)} className={`rounded-full border border-line px-2.5 py-1 font-medium text-ink-soft transition-colors hover:border-primary hover:text-primary ${i === 1 ? "max-sm:hidden lg:max-xl:hidden" : ""}`}>{e}</a>)}
      </p>
    </form>
  );
}

const SLUG = "sample-size-proportion";
/** The calculator's inputs that the sliders set, with its own starting values. */
const INPUTS = [{ id: "p", default: "0.5" }, { id: "d", default: "0.05" }] as Field[];
const SLIDER = [
  "mt-1 h-7 w-full cursor-pointer appearance-none rounded-control bg-transparent",
  "[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--color-primary)_var(--at),var(--color-line)_var(--at))]",
  "[&::-webkit-slider-thumb]:-mt-[7px] [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-surface [&::-webkit-slider-thumb]:shadow-raised",
  "[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line [&::-moz-range-progress]:h-1.5 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-primary",
  "[&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-primary [&::-moz-range-thumb]:bg-surface",
].join(" ");

function Slider({ name, short, said, value, max, set, unit }: { name: string; short: string; said: string; value: number; max: number; set: (v: number) => void; unit: string }) {
  return (
    <label className="block min-w-0 text-[13px] text-ink-soft">
      <span className="flex justify-between gap-2"><span className="sm:hidden">{short}</span><span className="max-sm:hidden">{name}</span><span className="font-semibold tabular-nums text-ink">{unit}{value}%</span></span>
      <input type="range" min={1} max={max} value={value} autoComplete="off" aria-label={said} onChange={(e) => set(Number(e.target.value))} className={SLIDER} style={{ "--at": `${((value - 1) / (max - 1)) * 100}%` } as CSSProperties} />
    </label>
  );
}

/** The standard normal value for 95% confidence, 1.96 before rounding. */
const Z95 = 1.959963984540054;
/**
 * The people needed to estimate one percentage: the Sample Size Calculator's formula (lib/stats/samplesize.ts, singleProportion). It is
 * written out because the calculator's own code would bring a whole statistics library to the homepage. The test compares the two for
 * every place the sliders can stand.
 */
export const surveySize = (prevalence: number, margin: number) => Math.ceil((Z95 ** 2 * prevalence * (100 - prevalence)) / margin ** 2 - 1e-9);

function SampleSize() {
  const [p, setP] = useState(50), [d, setD] = useState(5), n = surveySize(p, d);
  // The calculator opens with the same two values, through the inputs it keeps in this browser.
  const keep = () => writeDraft(browserStorage(), SLUG, INPUTS, { p: String(p / 100), d: String(d / 100) });
  return (
    <div>
      <p className="flex items-baseline justify-between gap-3"><span className={LABEL}>How big should your survey be?</span><span className="text-[13px] text-ink-muted sm:hidden">95% confidence</span></p>
      <div className="mt-2.5 grid grid-cols-2 gap-x-5">
        <Slider name="Expected prevalence" short="Prevalence" said="Expected prevalence, in percent" unit="" max={99} value={p} set={setP} />
        <Slider name="Margin of error" short="Margin of error" said="Margin of error, in percentage points" unit="±" max={10} value={d} set={setD} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3 rounded-control bg-surface-soft/70 px-3.5 py-2">
        <p aria-live="polite" className="flex items-baseline gap-2 text-[13px] text-ink-soft"><span className="text-[1.75rem] font-semibold leading-none tracking-[-0.02em] tabular-nums text-ink">{n.toLocaleString("en-GB")}</span><span>people<span className="max-sm:hidden"> at 95% confidence</span></span></p>
        <Link href="/tools/sample-size-calculator" prefetch={false} onClick={keep} className="inline-flex min-h-9 flex-none items-center gap-1 text-[13px] font-medium text-primary hover:underline">See every step<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
      </div>
    </div>
  );
}

function PickDesign({ designs }: { designs: DesignChoice[] }) {
  const [at, setAt] = useState(0), d = designs[at];
  return (
    // Without autoComplete="off" a browser that comes back to the page fills in the last choice, beside the first design's questions.
    <form action="/register" method="get" autoComplete="off">
      <Ask id="try-design" note={TOOLS[2].note}>What kind of study is it?</Ask>
      <div className="mt-2 flex gap-2">
        <span className="relative min-w-0 flex-1">
          <select id="try-design" name="next" onChange={(e) => setAt(e.target.selectedIndex)} className={`${BOX} appearance-none truncate pr-10`}>
            {designs.map((x) => <option key={x.design} value={`/dashboard?${new URLSearchParams({ design: x.design })}`}>{x.name}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
        </span>
        <button type="submit" className={BUTTON}>Start</button>
      </div>
      <div aria-live="polite" className="text-[13px] leading-5">
        <p className="mt-2.5 text-ink-muted">{d.sections} sections, with {d.questions} questions for this design:</p>
        <p className="mt-2 flex gap-1.5 whitespace-nowrap">{d.asks.map((a, i) => <span key={a} className={`rounded-full bg-surface-soft px-2.5 py-1 font-medium text-info-ink ${i === 2 ? "max-sm:hidden" : ""}`}>{a}</span>)}<span aria-hidden="true" className="py-1 text-ink-muted">…</span></p>
      </div>
    </form>
  );
}

/** A link at the card's foot. Its focus outline stands inside, because the card cuts off what is outside. */
const FOOT = "group flex items-center gap-2 px-4 py-2.5 hover:text-ink focus-visible:-outline-offset-2 sm:px-5";

export function TryNow({ designs, databases, freeTools }: { designs: DesignChoice[]; databases: number; freeTools: number }) {
  const [current, setCurrent] = useState(0), base = useId();
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + TOOLS.length) % TOOLS.length;
    setCurrent(next);
    document.getElementById(`${base}-tab-${next}`)?.focus();
  };
  return (
    <div className={`overflow-hidden rounded-frame bg-surface text-ink shadow-raised [--color-focus:var(--color-primary)] ${AT_ONCE}`}>
      <div className="p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-3 max-sm:sr-only"><h2 className="type-card">Try it now</h2><span className="text-[13px] text-ink-muted">{TOOLS[current].note}</span></div>
        <div role="tablist" aria-label="Try it now" className="grid sm:mt-3 grid-cols-3 gap-1 rounded-control bg-surface-soft p-1">
          {TOOLS.map((t, i) => (
            <button key={t.id} id={`${base}-tab-${i}`} type="button" role="tab" aria-selected={i === current} aria-controls={`${base}-panel-${i}`} tabIndex={i === current ? 0 : -1} onClick={() => setCurrent(i)} onKeyDown={(e) => onKey(e, i)}
              className={`flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.375rem] text-[13px] max-sm:gap-1 font-medium transition-colors ${i === current ? "bg-surface text-ink shadow-card" : "text-ink-soft hover:text-ink"}`}>
              <t.icon className="h-4 w-4 flex-none max-[24rem]:hidden" aria-hidden="true" />{t.name}
            </button>
          ))}
        </div>
        {/* One place for all three, so the card keeps its height. */}
        <div className="mt-4 grid">
          {[<FindPapers key="a" />, <SampleSize key="b" />, <PickDesign key="c" designs={designs} />].map((pane, i) => (
            <div key={i} id={`${base}-panel-${i}`} role="tabpanel" aria-labelledby={`${base}-tab-${i}`} className={`col-start-1 row-start-1 min-w-0 ${i === current ? "motion-safe:animate-[home-fade-in_.3s_ease-out]" : "invisible"}`}>{pane}</div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-line border-t border-line bg-canvas text-[13px] text-ink-soft">
        <Link href="/literature" prefetch={false} className={`${FOOT} rounded-bl-frame`}><span className="text-xl font-semibold leading-none tabular-nums text-ink">{databases}</span><span className="group-hover:underline">databases searched</span></Link>
        <Link href="/tools" prefetch={false} className={`${FOOT} rounded-br-frame`}><span className="text-xl font-semibold leading-none tabular-nums text-ink">{freeTools}</span><span className="group-hover:underline">free tools</span></Link>
      </div>
    </div>
  );
}
