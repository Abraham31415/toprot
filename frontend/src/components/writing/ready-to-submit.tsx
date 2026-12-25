"use client";

import type { ReadyItem, ReadyStatus } from "@/lib/writing/ready";
import { Hint } from "@/components/ds/hint";

// "Ready to submit?" at the top of the Journal tab: every pre-submission check in one short list. It shows results that already exist
// and runs nothing itself.

const LOOK: Record<ReadyStatus, { mark: string; cls: string; sr: string }> = {
  ok: { mark: "✓", cls: "text-emerald-700", sr: "Done" },
  todo: { mark: "!", cls: "text-amber-700", sr: "To do" },
  open: { mark: "○", cls: "text-navy/40", sr: "Not checked yet" },
};

export function ReadyToSubmit({ items }: { items: ReadyItem[] }) {
  const todo = items.filter((i) => i.status === "todo").length;
  const open = items.filter((i) => i.status === "open").length;
  const summary = todo ? `${todo} to do` : open ? `${open} not checked` : "All done";
  return (
    <section aria-label="Ready to submit" className="rounded-md border border-line p-2.5 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-navy">Ready to submit?</p>
        <span className={todo ? "text-amber-800" : open ? "text-navy/55" : "text-emerald-700"}>{summary}</span>
      </div>
      <Hint label="About this list" className="mt-0.5">
        Every check before you submit, in one place: the journal&apos;s limits, the citation style, the citation check, the reporting guideline
        marks on your Checklists tab and the last AI fit review. It only reads results that already exist. A circle means not checked yet, not
        a pass.
      </Hint>
      <ul className="mt-2 space-y-1.5">
        {items.map((i) => (
          <li key={i.id} className="flex gap-1.5">
            <span aria-hidden="true" className={`w-3 shrink-0 text-center font-bold ${LOOK[i.status].cls}`}>{LOOK[i.status].mark}</span>
            <span className="min-w-0"><span className="sr-only">{LOOK[i.status].sr}: </span><span className="font-medium text-navy">{i.label}</span> <span className="text-navy/70">{i.detail}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
