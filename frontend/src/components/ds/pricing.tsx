import { Hint } from "./hint";
import { Check, ChevronDown, Minus } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { Card } from "./card";

// Pricing: plan cards, a billing-period switch, a comparison table and an accordion for the questions people ask. All text comes from
// the caller, so prices and limits can come from the billing configuration and never be written into a component.

/** A short label on a plan, such as "Recommended". Words, not colour, carry the meaning. */
export function PlanBadge({ children }: { children: ReactNode }) {
  return <span className="inline-flex flex-none items-center rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-white">{children}</span>;
}

/**
 * One plan, in the order people read a plan: who it is for, the price, the action, the figures it is bought for, then what it adds.
 * Fixed minimum heights keep the price and the button on one line across a row of cards. The highlighted plan gets a cobalt border.
 */
export function PricingCard({ name, description, price, period, priceNote, cta, highlighted = false, badge, figures = [], featuresTitle, features }: {
  name: string; description: string; price: string; period?: string; priceNote?: ReactNode; cta: ReactNode; highlighted?: boolean; badge?: ReactNode;
  figures?: { value: string; label: string }[]; featuresTitle?: string; features: string[];
}) {
  return (
    <Card tone={highlighted ? "highlight" : "default"} padding="lg" className="flex h-full flex-col !p-7">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-lg font-semibold tracking-tight text-ink">{name}</h3>
        {badge}
      </div>
      <p className="type-support mt-2 min-h-[2.625rem]">{description}</p>
      <div className="mt-6">
        <p className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="text-[2.5rem] font-semibold leading-none tracking-tight text-ink tabular-nums">{price}</span>
          {period && <span className="type-support">{period}</span>}
        </p>
        <p className="type-caption mt-2 min-h-[1.125rem]">{priceNote}</p>
      </div>
      <div className="mt-6">{cta}</div>
      {figures.length > 0 && (
        <ul className="mt-7 space-y-2 border-t border-line pt-6 text-sm">
          {figures.map((f) => (
            <li key={f.label} className="flex items-baseline gap-2 text-ink-soft"><span className="font-semibold text-ink tabular-nums">{f.value}</span>{f.label}</li>
          ))}
        </ul>
      )}
      {features.length > 0 && (
        <div className="mt-6 border-t border-line pt-6">
          {featuresTitle && <p className="text-sm font-semibold text-ink">{featuresTitle}</p>}
          <ul className="mt-3 space-y-3">
            {features.map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-sm leading-5 text-ink-soft"><Check className="mt-0.5 h-4 w-4 flex-none text-teal-ink" strokeWidth={2.25} aria-hidden="true" /><span>{f}</span></li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/**
 * A choice between a few options shown as one pill, such as Monthly and Annual. A radio group: one tab stop, arrow keys move the choice.
 * Controlled, so the caller (a client component) owns the state.
 */
export function SegmentedControl<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + options.length) % options.length;
    onChange(options[next].value);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-card">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)} onKeyDown={(e) => onKey(e, i)}
            className={`inline-flex min-h-9 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors ${on ? "bg-navy text-white" : "text-ink-soft hover:text-ink"}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export type ComparisonRow = { label: string; values: (boolean | string)[]; group?: string; hint?: string };

/**
 * Plans side by side. The header row stays in view while the table scrolls on wide screens; on narrow screens the table scrolls sideways
 * with the feature names pinned. A tick or dash always comes with words for screen readers, so the table reads without colour or symbols.
 * The box is `relative` so those screen-reader words (positioned absolutely) stay inside it; without it they widened phone pages.
 */
export function FeatureComparison({ columns, columnNotes, rows, caption, highlightColumn }: { columns: string[]; columnNotes?: string[]; rows: ComparisonRow[]; caption: string; highlightColumn?: number }) {
  // A group heading goes before the first row of each group. Worked out up front so rendering does not reassign anything.
  const startsGroup = rows.map((r, i) => !!r.group && r.group !== rows[i - 1]?.group);
  const hl = (i: number) => (i === highlightColumn ? "bg-surface-soft/45" : "");
  return (
    <div className="relative overflow-x-auto rounded-card border border-line bg-surface shadow-card lg:overflow-visible">
      <table className="w-full min-w-[46rem] table-fixed border-separate border-spacing-0 text-left text-sm [&>tbody>tr:last-child>*]:border-b-0">
        <caption className="sr-only">{caption}</caption>
        <colgroup><col className="w-[31%]" />{columns.map((c) => <col key={c} />)}</colgroup>
        <thead>
          <tr>
            {/* The header sticks under the site header only on wide screens; on narrow ones the table is its own scroll box and pins the first column instead. */}
            <th scope="col" className="z-20 rounded-tl-card border-b border-line bg-surface px-5 py-4 align-bottom max-lg:sticky max-lg:left-0 lg:sticky lg:top-16"><span className="type-label !text-ink-muted">Compare features</span></th>
            {columns.map((c, i) => (
              <th key={c} scope="col" className={`z-10 border-b border-line px-4 py-4 text-center align-bottom lg:sticky lg:top-16 ${i === columns.length - 1 ? "rounded-tr-card" : ""} ${i === highlightColumn ? "bg-surface-soft" : "bg-surface"}`}>
                <span className={`block text-[15px] font-semibold ${i === highlightColumn ? "text-primary-hover" : "text-ink"}`}>{c}</span>
                {columnNotes?.[i] && <span className="type-caption mt-0.5 block font-normal">{columnNotes[i]}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.flatMap((r, ri) => {
            const out: ReactNode[] = [];
            if (startsGroup[ri]) {
              out.push(
                <tr key={`g-${r.group}`}>
                  <th scope="colgroup" colSpan={columns.length + 1} className={`border-b border-line bg-canvas px-5 pb-2.5 text-left text-xs font-semibold uppercase tracking-[0.08em] text-ink ${ri === 0 ? "pt-4" : "pt-7"}`}><span className="inline-block max-lg:sticky max-lg:left-5">{r.group}</span></th>
                </tr>,
              );
            }
            out.push(
              <tr key={`${r.group}-${r.label}`}>
                <th scope="row" className="border-b border-line bg-surface px-5 py-3.5 align-top font-normal max-lg:sticky max-lg:left-0 max-lg:z-[1]">
                  {/* The explanation sits behind a small "?" so the table stays light on a phone. */}
                  <span className="flex flex-wrap items-center gap-x-1.5">
                    <span className="text-ink">{r.label}</span>
                    {r.hint && <Hint compact label={`About ${r.label}`} className="[&[open]]:basis-full"><p className="font-normal">{r.hint}</p></Hint>}
                  </span>
                </th>
                {r.values.map((v, i) => (
                  <td key={i} className={`border-b border-line px-4 py-3.5 text-center align-top ${hl(i)}`}>
                    {v === true ? <><Check className="mx-auto h-[18px] w-[18px] text-teal-ink" strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Included</span></>
                      : v === false ? <><Minus className="mx-auto h-4 w-4 text-line-strong" aria-hidden="true" /><span className="sr-only">Not included</span></>
                      : <span className="text-ink-soft">{v}</span>}
                  </td>
                ))}
              </tr>,
            );
            return out;
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Questions and answers that open and close. Built on <details>, so keyboard and screen-reader behaviour is the browser's own. */
export function Accordion({ items }: { items: { q: string; a: ReactNode }[] }) {
  return (
    <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {items.map((it) => (
        <details key={it.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5 text-[15px] font-medium text-ink hover:bg-hover [&::-webkit-details-marker]:hidden">
            {it.q}
            <ChevronDown className="h-4 w-4 flex-none text-ink-muted transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="type-body px-6 pb-6">{it.a}</div>
        </details>
      ))}
    </div>
  );
}
