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

/** A looping screen recording in a plain browser frame. On a phone it runs edge to edge, so the recording is as large as it can be. */
export function ScreenClip({ clip, className = "" }: { clip: ClipSource; className?: string }) {
  return (
    <figure className={`-mx-4 min-w-0 overflow-hidden border-y border-line bg-surface shadow-raised sm:mx-0 sm:rounded-frame sm:border ${className}`}>
      <div className="flex items-center gap-2 border-b border-line bg-canvas px-3 py-2" aria-hidden="true">
        <span className="flex gap-1"><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /><span className="h-2.5 w-2.5 rounded-full bg-line-strong" /></span>
        <span className="type-caption mx-auto truncate rounded-control bg-surface px-3 py-0.5">toprot.org</span>
      </div>
      <LoopClip clip={clip} />
    </figure>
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
            className="group absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-3 bg-gradient-to-t from-navy/35 via-transparent to-transparent focus-visible:outline-none"
            aria-label={`Play the walkthrough (${duration})`}
          >
            <span className="relative flex h-16 w-16 items-center justify-center sm:h-20 sm:w-20">
              <span aria-hidden="true" className="absolute inset-0 rounded-full bg-primary/40 motion-safe:animate-[ping_2.4s_cubic-bezier(0,0,0.2,1)_infinite]" />
              <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-primary text-white shadow-raised ring-4 ring-white/90 transition-transform group-hover:scale-110 group-focus-visible:scale-110 group-focus-visible:ring-primary/50 sm:h-20 sm:w-20">
                <Play className="ml-1 h-7 w-7 fill-current sm:h-8 sm:w-8" aria-hidden="true" />
              </span>
            </span>
            <span className="rounded-full bg-white/95 px-4 py-1.5 text-sm font-semibold text-navy shadow-raised">Watch the walkthrough · {duration}</span>
          </button>
        )}
      </div>
    </figure>
  );
}
