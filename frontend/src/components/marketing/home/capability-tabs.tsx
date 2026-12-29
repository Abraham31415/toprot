"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, type LucideIcon } from "lucide-react";
import { IconWrapper, type Tone } from "@/components/ds/icons";
import { CAPABILITIES } from "./content";
import { PhoneClip, type ClipSource } from "./clip";

// The main parts of the workspace, one at a time: a short outcome, two practical points and a clip of that part in use.

export type Capability = { id: string; name: string; icon: LucideIcon; tone: Tone; outcome: string; points: string[]; href: string; clip: ClipSource };

export function CapabilityTabs() {
  const items = CAPABILITIES;
  const [current, setCurrent] = useState(0);
  const base = useId();
  const item = items[current];

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % items.length : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + items.length) % items.length : -1;
    if (next < 0) return;
    e.preventDefault();
    setCurrent(next);
    document.getElementById(`${base}-tab-${next}`)?.focus();
  };

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] lg:gap-14">
      <div className="min-w-0">
        <div role="tablist" aria-label="Parts of the workspace" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0">
          {items.map((it, i) => {
            const on = i === current;
            return (
              <button
                key={it.id} id={`${base}-tab-${i}`} type="button" role="tab" aria-selected={on} aria-controls={`${base}-panel`} tabIndex={on ? 0 : -1}
                onClick={() => setCurrent(i)} onKeyDown={(e) => onKey(e, i)}
                className={`flex flex-none items-center gap-3 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-medium transition-colors lg:rounded-card lg:border-transparent lg:px-4 lg:py-3 lg:text-base ${on ? "border-primary bg-surface text-ink shadow-card lg:border-line" : "border-line text-ink-soft hover:text-ink lg:hover:bg-surface/60"}`}
              >
                <IconWrapper icon={it.icon} tone={it.tone} size="sm" className="hidden lg:flex" />
                {it.name}
              </button>
            );
          })}
        </div>
        <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${current}`} className="mt-6 lg:mt-8 lg:pl-4">
          <p key={item.id} className="type-lead !text-ink motion-safe:animate-[home-fade-in_.35s_ease-out]">{item.outcome}</p>
          <ul className="mt-4 space-y-2.5">
            {item.points.map((p) => (
              <li key={p} className="type-body flex items-start gap-2.5"><Check className="mt-1 h-4 w-4 flex-none text-teal-ink" aria-hidden="true" /><span>{p}</span></li>
            ))}
          </ul>
          <Link href={item.href} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">More about the {item.name}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        </div>
      </div>
      <PhoneClip key={item.id} clip={item.clip} className="motion-safe:animate-[home-fade-in_.35s_ease-out]" />
    </div>
  );
}
