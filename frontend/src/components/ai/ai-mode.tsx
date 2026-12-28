"use client";

import type { AiMode } from "@/lib/ai/modes";
import { Hint } from "@/components/ds/hint";

// Standard or Deep, the same everywhere. Standard is the default. Deep says plainly that it uses more credits; the rest is behind a Hint.

export function AiModeSwitch({ value, onChange, disabled = false, className = "" }: { value: AiMode; onChange: (m: AiMode) => void; disabled?: boolean; className?: string }) {
  const opt = (m: AiMode, label: string) => (
    <button type="button" role="radio" aria-checked={value === m} disabled={disabled} onClick={() => onChange(m)}
      className={`px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${value === m ? "bg-cobalt text-white" : "bg-white text-navy hover:bg-soft"}`}>{label}</button>
  );
  return (
    <div className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <div role="radiogroup" aria-label="AI mode" className="inline-flex overflow-hidden rounded-md border border-navy/25">
        {opt("standard", "Standard")}{opt("deep", "Deep")}
      </div>
      {value === "deep" && <span className="text-xs text-navy/60">uses more credits</span>}
      <Hint label="Standard or Deep?" compact>
        <p>Standard is right for most requests.</p>
        <p>Deep uses a stronger model that reads and checks more carefully. It takes longer and uses more credits, and it is part of the paid plans.</p>
      </Hint>
    </div>
  );
}
