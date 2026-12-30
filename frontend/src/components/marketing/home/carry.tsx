"use client";

import { ArrowRight, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ARRIVES, AT_ONCE, LEAVES, MARKED, THREAD, TYPED } from "./motion";
import { Words } from "./words";

// One part of a made-up protocol, carried into Data Studio, the dissertation and the manuscript. A visitor picks a part and the other pages
// follow. Until then the pages go through the parts by themselves while they are in view, as if someone typed each part and the other pages
// did their work (motion.ts). It is there to watch and to pick from: nothing can be typed into it. The pages are drawn on the server
// (first-screen.tsx), all of them at once, so nothing below moves when they change: every part keeps its place, and only one is seen.

export type CarriedPage = {
  /** Where on the page it stands, what is printed around the words, and whether it is set as a document. */
  where: string;
  heading?: string;
  before: string;
  words?: string;
  after?: string;
  paper: boolean;
  /** The study's own details under the words, and the same in a sentence. */
  rest: ReactNode;
  result: string;
};

export type CarriedPart = {
  section: string;
  short: string;
  /** The field in the protocol, its words, and what stands beside its name. */
  field: string;
  words: string;
  note?: string;
  pages: CarriedPage[];
};

/** The protocol's field, outlined as the app outlines one while someone types in it. */
const FIELD = "mt-1 rounded-control border border-line-strong bg-surface px-2 py-1.5 text-[15px] leading-snug md:text-[13px] motion-safe:in-data-on:animate-[home-focus_calc(var(--type)+.3s)_var(--start)_backwards]";
/** All the parts stand in one place. On a phone the thread runs down the side, so the words start after it. */
const CELL = "[grid-area:1/1] min-w-0", PAD = "pl-12 pr-3.5 md:pl-3.5";
const DOT = "absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full";
/** How long each part stays. The time is a line that grows under it, so stopping the line stops the pages: out of view, and while a page is in use. */
const STAYS = "motion-reduce:hidden motion-safe:animate-[feature-grow_var(--stay)_linear_both] group-data-idle/carry:[animation-play-state:paused] group-hover/pages:[animation-play-state:paused] group-focus-within/pages:[animation-play-state:paused]";
/** When each page starts its own work, in seconds: the words are nearly typed, and one page follows another. */
const TURNS = [0, 0.75, 1.15, 1.55], COUNTED = 1300;

export function Carry({ heads, parts, start }: { heads: { icon: ReactNode; name: string }[]; parts: CarriedPart[]; start: string }) {
  const [{ on, was, turn }, go] = useState({ on: 0, was: -1, turn: 0 }), [playing, setPlaying] = useState(true);
  const frame = useRef<HTMLDivElement>(null);
  const part = parts[on];

  const show = (k: number) => { if (k !== on) go({ on: k, was: on, turn: turn + 1 }); };
  const next = () => show((on + 1) % parts.length);
  const shown = (k: number) => (k === on ? "" : undefined);

  // The pages wait until they cross the middle of the screen, and whenever they leave it.
  useEffect(() => {
    const el = frame.current!, seen = new IntersectionObserver(([e]) => el.toggleAttribute("data-idle", !e.isIntersecting), { rootMargin: "-25% 0px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // The figures under the chart count up to their value as they arrive.
  useEffect(() => {
    if (!turn || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const figures = [...frame.current!.querySelectorAll("[data-on] [data-counts]")].map((e) => e.firstChild as Text), full = figures.map((f) => f.data), from = performance.now() + COUNTED;
    let tick = 0;
    const count = () => {
      const share = Math.min(1, Math.max(0, (performance.now() - from) / 500));
      figures.forEach((f, i) => { f.data = share < 1 ? full[i].replace(/\d+(\.\d+)?/g, (n, d = ".") => (+n * share).toFixed(d.length - 1)) : full[i]; });
      if (share < 1) tick = requestAnimationFrame(count);
    };
    count();
    return () => { cancelAnimationFrame(tick); figures.forEach((f, i) => { f.data = full[i]; }); };
  }, [turn]);

  return (
    <div ref={frame} data-idle="" role="group" aria-label="One study, carried from page to page" className={`group/carry [--type:1.1s] ${AT_ONCE}`} style={{ "--start": turn ? "0s" : "0.5s", "--stay": turn ? "9s" : "6s" } as CSSProperties}>
      <div className="group/pages grid [mask-image:linear-gradient(black_calc(100%-4.5rem),transparent)] md:grid-cols-4 md:grid-rows-[auto_auto_1fr] md:gap-x-4 lg:gap-x-8">
        {heads.map((h, i) => {
          const last = i === heads.length - 1, page = part.pages[i - 1];
          return (
            <div key={h.name} style={{ "--at": `calc(var(--start) + ${TURNS[i]}s)` } as CSSProperties} {...(page ? { role: "img", "aria-label": `${h.name}, ${page.where}: ${page.before}${page.words ?? part.words}${page.after ?? ""}. ${page.result}` } : {})}
              className={`relative grid min-w-0 grid-cols-1 text-ink [--color-focus:var(--color-primary)] md:row-span-3 md:grid-rows-subgrid ${i ? "max-md:-mt-3" : ""}`}>
              <span className="absolute inset-0 rounded-t-card bg-surface shadow-raised" />
              <p className="relative flex items-center gap-2 rounded-t-card border-b border-line bg-canvas px-3.5 py-2.5 text-[13px]">
                {i > 0 && <span className="absolute left-[23px] top-0 z-10 h-2 w-0.5 bg-teal md:hidden" />}
                {h.icon}<span className="whitespace-nowrap font-semibold">{h.name}</span>
                <span className="ml-auto grid min-w-0 text-right text-xs text-ink-muted md:max-xl:hidden">
                  {parts.map((p, k) => { const [title, more] = (p.pages[i - 1]?.where ?? p.section).split(/(?=: Research)/); return <span key={p.short} data-on={shown(k)} className={`truncate ${CELL}`}><span className={k === on ? ARRIVES : k === was ? LEAVES : "invisible"}>{title}<span className="max-[23.4rem]:hidden md:hidden">{more}</span></span></span>; })}
                </span>
              </p>

              <div className="relative grid min-w-0">
                <span className="absolute inset-0 border-teal/60 bg-teal/15 md:border-y" />
                {/* The thread: down the side on a phone, across the gaps between the pages on a wider screen. */}
                <span className={`absolute left-[23px] w-0.5 bg-teal md:hidden ${i ? "top-0" : "top-1/2"} ${last ? "bottom-1/2" : "bottom-0"}`} />
                <span className={`${DOT} left-6 -translate-x-1/2 bg-teal md:hidden`} />
                {i > 0 && <><span className={`absolute right-full top-1/2 -mt-[1.5px] hidden h-[3px] w-4 overflow-hidden md:block lg:w-8 ${THREAD}`}><span key={turn} className="absolute inset-0 bg-linear-to-r from-transparent via-white to-transparent motion-reduce:hidden motion-safe:animate-[home-runs_.5s_linear_calc(var(--start)+var(--gap))_both]" style={{ "--gap": `${i * 0.2}s` } as CSSProperties} /></span><span className={`${DOT} left-0 hidden -translate-x-1/2 md:block ${THREAD}`} /></>}
                {!last && <span className={`${DOT} right-0 hidden translate-x-1/2 md:block ${THREAD}`} />}

                {parts.map((p, k) => {
                  const c = p.pages[i - 1];
                  return (
                    <div key={p.short} data-on={shown(k)} className={`relative flex items-center py-3 ${last ? "" : "max-md:pb-4"} ${CELL} ${PAD} ${k === on ? "" : "invisible"}`}>
                      {c ? (
                        <p className={`min-w-0 break-words leading-snug ${c.after ? "" : "text-balance"} ${c.paper ? "font-[Times_New_Roman,Times,serif] text-[15px]" : "text-[13px]"} ${c.after ? "" : c.paper ? "font-bold" : "font-medium"}`}>
                          {c.heading && <span className="block font-bold">{c.heading}</span>}
                          <span className={TYPED}>{c.before}{c.after ? <span className={`-mx-px px-[3px] ${MARKED}`}><Words>{c.words ?? p.words}</Words></span> : p.words}{c.after}</span>
                        </p>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted"><span className="whitespace-nowrap">{p.field}</span>{p.note && <span className="truncate font-normal md:max-lg:hidden">{p.note}</span>}</p>
                          <p className={FIELD}><span className={TYPED}>{p.words}</span></p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={`relative overflow-hidden md:h-[22rem] ${last ? "max-md:h-60" : ""} ${i === 2 ? "max-md:hidden" : ""}`}>
                {!last && <span className="absolute inset-y-0 left-[23px] w-0.5 bg-teal md:hidden" />}
                {i === 0 ? (
                  <ul aria-label="Parts of the protocol" className={`flex flex-wrap gap-1.5 pb-6 pt-3.5 md:grid md:grid-cols-1 lg:gap-[5px] ${PAD}`}>
                    {parts.map((p, k) => (
                      <li key={p.short} className="min-w-0">
                        <button type="button" aria-pressed={k === on} onClick={() => { setPlaying(false); show(k); }}
                          className={`relative block min-h-10 w-full overflow-hidden rounded-control border px-2 text-left text-[13px] leading-snug transition-colors duration-300 lg:py-[3px] lg:leading-[17px] ${k === on ? "border-teal bg-teal/15" : "border-line-strong hover:border-primary hover:bg-hover"}`}>
                          <span className="lg:hidden">{p.short}</span>
                          <span className="hidden lg:block"><span className="block text-xs text-ink-muted">{p.field}</span><span className="block truncate">{p.words}</span></span>
                          {k === on && playing && <span key={turn} onAnimationEnd={next} className={`absolute inset-x-0 bottom-0 h-[3px] origin-left bg-teal ${STAYS}`} />}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="grid">
                    {parts.map((p, k) => (
                      <div key={p.short} data-on={shown(k)} className={`relative pt-3.5 ${last ? "" : "max-md:pb-6"} ${CELL} ${PAD} ${k === on ? "" : k === was ? LEAVES : "invisible"}`}>
                        {p.pages[i - 1].rest}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex min-h-14 flex-wrap items-center gap-x-4 pb-5 pt-2 text-[13px] leading-snug text-white/75">
        <button type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? "Stop the pages from changing" : "Let the pages change by themselves"}
          className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-full border border-white/40 text-white transition-colors hover:bg-white/10 motion-reduce:hidden">
          {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="h-4 w-4 translate-x-px fill-current" aria-hidden="true" />}
        </button>
        <p className="min-w-0 flex-1 basis-52">Pick another part of this example protocol, and every page follows.</p>
        <Link href={start} prefetch={false} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-white hover:underline max-sm:motion-safe:pl-14">Start with your own study<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
      </div>
    </div>
  );
}
