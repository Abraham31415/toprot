"use client";

import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { usePrefersReducedMotion } from "@/components/brand/animated-logo";

// Short screen recordings of the real app (fictional demo data), with captions burned in. A clip loads nothing until it is near the
// screen, plays muted on a loop only while it is in view, and never starts by itself for people who ask for reduced motion: they see the
// first frame and a play button.

export type ClipSource = { src: string; poster: string; width: number; height: number; label: string };

/** A looping clip that plays while visible. `label` describes what it shows, for screen readers. */
export function LoopClip({ clip, className = "" }: { clip: ClipSource; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = usePrefersReducedMotion();
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v || reduced) return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { v.play().then(() => setStarted(true)).catch(() => {}); } else v.pause();
    }, { threshold: 0.35 });
    io.observe(v);
    return () => io.disconnect();
  }, [reduced, clip.src]);

  return (
    <div className={`relative ${className}`}>
      <video
        ref={ref} muted loop playsInline preload="none" poster={clip.poster} width={clip.width} height={clip.height}
        aria-label={clip.label} className="block h-auto w-full bg-canvas"
      >
        <source src={clip.src} type="video/mp4" />
      </video>
      {reduced && !started && (
        <button
          type="button" onClick={() => { ref.current?.play().then(() => setStarted(true)).catch(() => {}); }}
          className="absolute inset-0 flex items-center justify-center bg-navy/10 transition-colors hover:bg-navy/20"
          aria-label={`Play: ${clip.label}`}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-navy shadow-raised"><Play className="ml-0.5 h-5 w-5" aria-hidden="true" /></span>
        </button>
      )}
    </div>
  );
}

/** A clip recorded at phone width, in a plain phone outline. */
export function PhoneClip({ clip, className = "" }: { clip: ClipSource; className?: string }) {
  return (
    <div className={`mx-auto w-full max-w-[280px] ${className}`}>
      <div className="overflow-hidden rounded-[2.2rem] border-[8px] border-navy bg-navy shadow-raised">
        <LoopClip clip={clip} className="overflow-hidden rounded-[1.6rem]" />
      </div>
    </div>
  );
}

/** The longer walkthrough: nothing loads until the visitor presses play, and it has the browser's own controls. */
export function WalkthroughVideo({ clip, duration }: { clip: ClipSource; duration: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  return (
    <figure className="overflow-hidden rounded-frame border border-line bg-surface shadow-raised">
      <div className="flex items-center gap-2 border-b border-line bg-canvas px-3 py-2" aria-hidden="true">
        <span className="flex gap-1"><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /></span>
        <span className="type-caption mx-auto truncate rounded-control bg-surface px-3 py-0.5">toprot.org</span>
      </div>
      <div className="relative">
        <video
          ref={ref} controls={started} playsInline preload="none" poster={clip.poster} width={clip.width} height={clip.height}
          aria-label={clip.label} className="block h-auto w-full bg-canvas" onEnded={() => setStarted(false)}
        >
          <source src={clip.src} type="video/mp4" />
        </video>
        {!started && (
          <button
            type="button" onClick={() => { setStarted(true); void ref.current?.play(); }}
            className="group absolute inset-0 flex items-center justify-center bg-navy/15 transition-colors hover:bg-navy/25"
            aria-label={`Play the walkthrough (${duration})`}
          >
            <span className="flex items-center gap-3 rounded-full bg-white/95 py-2.5 pl-2.5 pr-5 text-sm font-semibold text-navy shadow-raised transition-transform group-hover:scale-[1.03]">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-white"><Play className="ml-0.5 h-4 w-4" aria-hidden="true" /></span>
              Watch the walkthrough · {duration}
            </span>
          </button>
        )}
      </div>
    </figure>
  );
}
