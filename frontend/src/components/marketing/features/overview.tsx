import { Check, ChevronDown, Search } from "lucide-react";
import type { ForestRow } from "@/lib/datastudio/engine/common";
import { FOUND, SAVED, SAVED_ITEM, SEARCH, TOTALS } from "@/lib/features/demo/search";
import { TRIALS, demoPooled } from "@/lib/features/demo/trials";
import { citedAs } from "@/lib/features/demo/writing";
import { shortCitation } from "@/lib/literature/convert";
import { SOURCE_INFO, SOURCE_ORDER } from "@/lib/literature/types";
import { References } from "./doc";
import { Sheet, Tag, Visual } from "./kit";

// What the main Features page draws for the features that have no page of their own: a real search, a paper cited two ways and a
// meta-analysis of published trials. Its other visuals come from the feature pages.

/** The rest of what a feature does, folded, so that the pictures and one sentence come first. */
export function Details({ about, items, dark = false }: { about: string; items: string[]; dark?: boolean }) {
  return (
    <details className="group mt-2.5">
      <summary className={`inline-flex cursor-pointer list-none items-center gap-1 rounded-sm text-sm font-medium [&::-webkit-details-marker]:hidden ${dark ? "text-white/85 hover:text-white" : "text-ink-soft hover:text-ink"}`}>
        Details<span className="sr-only"> about {about}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 transition group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <DetailList items={items} className={`mt-3 ${dark ? "text-white/75" : "text-ink-soft"}`} />
    </details>
  );
}
export function DetailList({ items, className = "" }: { items: string[]; className?: string }) {
  return <ul className={`list-disc space-y-2 pl-5 text-sm leading-relaxed ${className}`}>{items.map((d) => <li key={d}>{d}</li>)}</ul>;
}

const byline = (w: (typeof FOUND)[number]) => `${shortCitation(w.authors, w.year)} · ${w.journal}`;
const names = (w: (typeof FOUND)[number]) => w.foundIn.map((s) => SOURCE_INFO[s].name).join(", ");

export function SearchResults() {
  return (
    <Visual label={`A search for "${SEARCH.keywords}", made on ${SEARCH.on}: ${SOURCE_ORDER.filter((s) => TOTALS[s]).map((s) => `${TOTALS[s]!.toLocaleString("en-GB")} papers in ${SOURCE_INFO[s].name}`).join(", ")}. Four of them: ${FOUND.map((w) => `${w.title} (${byline(w)}), found in ${names(w)}`).join("; ")}.`}>
      <Sheet>
        <div className="border-b border-line bg-canvas p-4 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-control border border-line-strong bg-surface px-3 text-[15px]"><Search className="h-4 w-4 flex-none text-ink-muted" /><span className="truncate">{SEARCH.keywords}</span></span>
            <span className="flex h-11 items-center rounded-control bg-primary px-4 text-sm font-medium text-white max-sm:hidden">Search</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
            {SOURCE_ORDER.map((s) => (
              <span key={s} className={`flex items-center gap-1.5 text-[13px] ${TOTALS[s] ? "font-medium" : "text-ink-muted"}`}>
                <span className={`flex h-4 w-4 items-center justify-center rounded-[4px] ${TOTALS[s] ? "bg-primary text-white" : "border border-line-strong bg-surface"}`}>{TOTALS[s] && <Check className="h-3 w-3" strokeWidth={3.5} />}</span>
                {SOURCE_INFO[s].name}{TOTALS[s] && <span className="font-normal tabular-nums text-ink-muted">{TOTALS[s]!.toLocaleString("en-GB")}</span>}
              </span>
            ))}
          </div>
        </div>
        {FOUND.map((w) => (
          <div key={w.id} className="border-b border-line px-4 py-3.5 last:border-b-0 sm:px-5">
            <p className="text-balance text-[15px] font-medium leading-snug text-primary">{w.title}</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
              <p className="text-[13px] text-ink-soft">{byline(w)}</p>
              {w === SAVED ? <Tag tone="good"><Check className="h-3 w-3" strokeWidth={3} />In project</Tag> : <p className="text-[13px] text-ink-muted">Found in {names(w)}</p>}
            </div>
          </div>
        ))}
      </Sheet>
    </Visual>
  );
}

const STYLES = [["apa", "APA"], ["elsevier-vancouver", "Vancouver"]] as const;
/** A citation as plain text: the styles write the ampersand and superscripts as HTML. */
const asText = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#38;|&amp;/g, "&");

export function CitedTwoWays() {
  const cited = STYLES.map(([id, name]) => ({ name, ...citedAs(SAVED_ITEM, id) }));
  return (
    <Visual label={`One saved paper, ${byline(SAVED)}, written in two citation styles. ${cited.map((c) => `${c.name}: ${asText(c.label)}`).join(". ")}.`}>
      <Sheet className="px-4 py-3.5">
        <p className="text-balance text-[15px] font-medium leading-snug">{SAVED.title}</p>
        <p className="mt-1 text-[13px] text-ink-soft">{byline(SAVED)}</p>
      </Sheet>
      <div className="ml-6 border-l-2 border-accent-ocean/35 pt-4">
        {cited.map((c, i) => (
          <div key={c.name} className={`relative pl-5 ${i ? "pt-3" : ""} ${i === cited.length - 1 ? "after:absolute after:-left-0.5 after:bottom-0 after:h-[calc(100%-2.25rem)] after:w-0.5 after:bg-[color-mix(in_oklab,var(--color-accent-ocean)_10%,var(--color-canvas))]" : ""}`}>
            <span className={`absolute left-0 w-5 border-t-2 border-accent-ocean/35 ${i ? "top-8" : "top-5"}`} />
            <div className="rounded-control border border-line bg-surface px-4 py-3 shadow-card">
              <p className="flex items-center justify-between gap-3 text-[13px] font-semibold">{c.name}<span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-sm font-normal text-primary" style={{ fontFamily: '"Times New Roman", Times, serif' }}>{asText(c.label)}</span></p>
              <div className="text-sm leading-snug text-ink-soft" style={{ fontFamily: '"Times New Roman", Times, serif' }}><References entries={[c.reference]} /></div>
            </div>
          </div>
        ))}
      </div>
    </Visual>
  );
}

// --- Meta-analysis -----------------------------------------------------------------------------------------------------------------------

const AXIS = { from: 0.065, to: 7.5, ticks: [0.1, 0.5, 1, 2, 4] };
/** Where a ratio stands on the log axis, in percent. */
const at = (v: number) => (Math.log(v / AXIS.from) / Math.log(AXIS.to / AXIS.from)) * 100;
const COLUMNS = "grid grid-cols-[8.75rem_minmax(0,1fr)] items-center gap-x-3 px-4 sm:grid-cols-[11rem_minmax(0,1fr)_8.25rem] sm:gap-x-5 sm:px-6";
const One = () => <span className="absolute inset-y-0 border-l border-dashed border-line-strong" style={{ left: `${at(1)}%` }} />;

function TrialLine({ row, i }: { row: ForestRow; i: number }) {
  const from = at(row.lo), width = at(row.hi) - from, dot = at(row.est), side = 5 + Math.sqrt(row.weight ?? 0) * 2.4;
  return (
    <div className={`${COLUMNS} h-8 text-[13px]`}>
      <span className="leading-tight">{row.label}</span>
      <span className="relative h-full">
        <One />
        <span className="absolute top-1/2 -mt-px h-0.5 rounded-full bg-primary motion-safe:animate-[feature-grow_.7s_cubic-bezier(.2,.8,.2,1)_both]" style={{ left: `${from}%`, width: `${width}%`, transformOrigin: `${((dot - from) / width) * 100}% 50%`, animationDelay: `${i * 45}ms` }} />
        <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-primary" style={{ left: `${dot}%`, width: side, height: side }} />
      </span>
      <span className="hidden text-right tabular-nums text-ink-soft sm:block">{row.text}</span>
    </div>
  );
}

export function PooledTrials() {
  const chart = demoPooled().charts[0];
  if (chart.kind !== "forest") throw new Error("The meta-analysis has no forest plot");
  const trials = chart.rows.filter((r) => r.kind === "study"), pooled = chart.rows.find((r) => r.kind === "pooled")!, from = at(pooled.lo), width = at(pooled.hi) - from, tip = ((at(pooled.est) - from) / width) * 100;
  return (
    <Visual label={`A forest plot of ${trials.length} published trials of the BCG vaccine against tuberculosis, as risk ratios: ${trials.map((t) => `${t.label} ${t.text}`).join(", ")}. Pooled: ${pooled.text}. ${chart.notes?.[0] ?? ""}`}>
      <Sheet title={`Tuberculosis in ${TRIALS.length} BCG vaccine trials`} note={chart.effectLabel} className="!border-white/20">
        <div className="pt-2">{trials.map((t, i) => <TrialLine key={t.label} row={t} i={i} />)}</div>
        <div className={`${COLUMNS} mt-1.5 h-11 border-t border-line-strong bg-canvas text-[13px] font-semibold`}>
          <span>All trials<span className="font-normal text-ink-soft sm:hidden"><br />{pooled.text}</span></span>
          <span className="relative h-full"><One /><span className="absolute top-1/2 h-4 -translate-y-1/2 bg-teal" style={{ left: `${from}%`, width: `${width}%`, clipPath: `polygon(0 50%, ${tip}% 0, 100% 50%, ${tip}% 100%)` }} /></span>
          <span className="hidden text-right tabular-nums sm:block">{pooled.text}</span>
        </div>
        <div className={`${COLUMNS} border-t border-line pb-3 pt-1.5 text-xs text-ink-muted`}>
          <span>{chart.xLabel}</span>
          <span className="relative h-4">{AXIS.ticks.map((t) => <span key={t} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${at(t)}%` }}>{t}</span>)}</span>
        </div>
      </Sheet>
    </Visual>
  );
}
