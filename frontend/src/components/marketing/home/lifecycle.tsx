"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Pause, Play } from "lucide-react";
import { usePrefersReducedMotion } from "@/components/brand/animated-logo";
import { BrowserBar } from "./clip";
import { STAGES } from "./content";
import { AT_ONCE, THREAD } from "./motion";

// The five stages of a research project as one player: a recording of the stage in the running app, and beside it the stages on a thread
// that fills as the recording plays. Where the two stand side by side it goes on to the next stage by itself until the visitor picks one;
// then, and on a phone, it repeats the stage it shows. A stage plays when it is picked, even after a pause, and only while it is in view.
// Nothing plays by itself for people who ask for less motion or less data.

const LAST = STAGES.length - 1, BESIDE = "(min-width: 768px)";
const savesData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

export function Lifecycle() {
  const root = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), chosen = useRef(false);
  const reduced = usePrefersReducedMotion();
  const [at, setAt] = useState(0);
  const [wanted, setWanted] = useState<boolean | null>(null); // what the visitor asked for with the button, if anything
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const v = video.current;
    if (!v || !(wanted ?? !(reduced || savesData()))) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.35 });
    io.observe(v);
    return () => { io.disconnect(); v.pause(); };
  }, [at, wanted, reduced]);

  // On a phone the stages stand under the recording, which may have scrolled away.
  const face = () => { if (!matchMedia(BESIDE).matches) frame.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" }); };
  const show = (i: number) => { root.current?.style.setProperty("--played", "0"); setAt(i); };
  const ended = () => {
    if (!chosen.current && at < LAST && matchMedia(BESIDE).matches) return show(at + 1);
    const v = video.current!;
    v.currentTime = 0;
    v.play().catch(() => {});
  };
  const started = () => {
    setPlaying(true);
    if (at < LAST) new Image().src = STAGES[at + 1].clip.poster; // so that the next recording opens on its first picture
  };

  return (
    <div ref={root} className={`${AT_ONCE} -mx-4 grid gap-y-5 bg-navy p-4 pb-6 text-white [--color-focus:white] [--played:0] [background-image:linear-gradient(rgb(255_255_255/0.055)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.055)_1px,transparent_1px)] [background-size:32px_32px] sm:mx-0 sm:rounded-frame sm:p-6 md:grid-cols-[13.5rem_minmax(0,1fr)] md:gap-x-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-x-10 lg:p-8`}>
      <div className="min-w-0 md:order-2">
        <div ref={frame} className="-mx-4 -mt-4 scroll-mt-16 overflow-hidden bg-surface text-ink shadow-raised sm:mx-0 sm:mt-0 sm:rounded-card">
          <BrowserBar />
          <video
            key={at} ref={video} muted playsInline preload="none" poster={STAGES[at].clip.poster} width={STAGES[at].clip.width} height={STAGES[at].clip.height} aria-label={STAGES[at].clip.label}
            className="block h-auto w-full bg-canvas motion-safe:animate-[home-fade-in_.35s_ease-out]" onPlay={started} onPause={() => setPlaying(false)} onEnded={ended}
            onTimeUpdate={(e) => root.current?.style.setProperty("--played", String(e.currentTarget.currentTime / (e.currentTarget.duration || 1)))}
          >
            <source src={STAGES[at].clip.src} type="video/mp4" />
          </video>
        </div>
        <div className="mt-4 flex items-start gap-3.5">
          <button type="button" onClick={() => { setWanted(!playing); if (!playing) face(); }} aria-label={playing ? "Pause the recording" : "Play the recording"} className="flex h-10 w-10 flex-none items-center justify-center rounded-full border border-white/40 transition-colors hover:bg-white/10">
            {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="h-4 w-4 translate-x-px fill-current" aria-hidden="true" />}
          </button>
          <div className="grid min-w-0 flex-1">
            {STAGES.map((s, i) => (
              <div key={s.title} className={`[grid-area:1/1] ${i === at ? "motion-safe:animate-[home-fade-in_.35s_ease-out]" : "invisible"}`}>
                <p className="text-balance font-medium leading-snug sm:text-lg">{s.does}</p>
                {s.passes && <p className="mt-1 flex items-start gap-1.5 text-[15px] leading-snug text-white/75 max-sm:hidden"><ArrowRight className="mt-0.5 h-4 w-4 flex-none text-[var(--toprot-logo-pages-on-dark)]" aria-hidden="true" /><span className="first-letter:uppercase">{s.passes}</span></p>}
              </div>
            ))}
          </div>
        </div>
      </div>

      <ol aria-label="Stages of a research project" className="flex flex-col md:justify-between">
        {STAGES.map((s, i) => (
          <li key={s.title} className={s.gives ? "md:flex-1" : ""}>
            <div className="flex h-full flex-col">
              <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => { chosen.current = true; setWanted((w) => w || null); show(i); face(); }} className={`group flex w-full items-center gap-3.5 rounded-control py-1.5 pl-1.5 pr-3 text-left text-[15px] transition-colors ${i === at ? "bg-white/10 font-semibold" : "text-white/80 hover:bg-white/5 hover:text-white"}`}>
                <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-full text-sm font-semibold tabular-nums transition-colors ${i <= at ? `${THREAD} text-navy` : "border border-white/35"}`}>{i < at ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> : i + 1}</span>
                {s.title}
              </button>
              {s.gives && (
                <p className="flex min-h-7 flex-1 items-center gap-3.5 md:min-h-9 pl-[1.4375rem]">
                  <span className="relative h-full w-0.5 flex-none self-stretch overflow-hidden bg-white/20"><span className={`absolute inset-0 origin-top transition-transform duration-300 ease-linear ${THREAD}`} style={{ transform: `scaleY(${i < at ? 1 : i === at ? "var(--played)" : 0})` }} /></span>
                  <span className={`ml-[0.9375rem] rounded-full border px-2.5 py-0.5 text-xs transition-colors ${i < at ? "border-[var(--toprot-logo-pages-on-dark)]/60 text-[var(--toprot-logo-pages-on-dark)]" : "border-white/20 text-white/70"}`}>{s.gives}</span>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
