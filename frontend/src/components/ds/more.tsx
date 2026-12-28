"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * A row of related buttons kept behind one: "Insert", "Export", "More". Pressing it shows the buttons on their own line in the same
 * row (not a floating menu, so nothing runs off a phone screen). The buttons stay mounted while hidden, so one with its own state,
 * such as Save to cloud, keeps it. With closeOnPick, choosing a button hides the row again.
 */
export function More({ label, children, closeOnPick = false, keepFocus = false, className = "", buttonClassName }: {
  label: ReactNode;
  children: ReactNode;
  closeOnPick?: boolean;
  /** For editor toolbars: pressing does not take the cursor out of the text. */
  keepFocus?: boolean;
  className?: string;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={id} onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
        onClick={() => setOpen((o) => !o)}
        className={buttonClassName ?? "inline-flex items-center gap-0.5 font-medium text-cobalt hover:underline"}>
        {label}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} onClick={closeOnPick ? (e) => { if ((e.target as HTMLElement).closest("button, a")) setOpen(false); } : undefined}
        className={`flex basis-full flex-wrap items-center gap-1.5 ${className}`}>
        {children}
      </div>
    </>
  );
}
