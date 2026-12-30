import { CircleHelp } from "lucide-react";
import type { ReactNode } from "react";

/**
 * How-to text kept out of the way: a small "?" that opens a short explanation. Use it for instructions people need once, not for
 * warnings that stop a mistake (those stay visible). Works without JavaScript, so it can sit in server components.
 */
export function Hint({ children, label = "How this works", className = "", compact = false }: { children: ReactNode; label?: string; className?: string; compact?: boolean }) {
  return (
    <details className={`group text-xs text-navy/70 ${className}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-ink-muted hover:text-cobalt [&::-webkit-details-marker]:hidden">
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
        {/* compact: only the "?" shows; the label is still read out. */}
        <span className={compact ? "sr-only" : undefined}>{label}</span>
      </summary>
      <div className="mt-1 max-w-prose space-y-1">{children}</div>
    </details>
  );
}
