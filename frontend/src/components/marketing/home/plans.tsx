"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { ButtonLink } from "@/components/ds/button";
import { FeatureComparison, PlanBadge, SegmentedControl } from "@/components/ds/pricing";
import type { ComparisonRow } from "@/lib/billing/plan-display";
import { formatMoney } from "@/lib/billing/catalog";

// The homepage's plans: a Monthly / Annual switch (only when annual prices exist), one card per plan with the few facts that differ
// most, and the full comparison, grouped by stage of the research, behind a tap. Every figure comes from the billing and plan-limit
// data the pricing page uses.

export type HomePlan = {
  key: string; name: string; tagline: string; monthlyUsd: number | null; annualUsd: number | null; team: boolean; highlighted: boolean;
  facts: { label: string; value: string }[];
};

type Billing = "month" | "year";
/** How the comparison marks a limit the team has together. The card says it once, under its rows. */
const SHARED = ", shared";
const money = (n: number) => formatMoney(n, "USD").replace(/^US/, "").replace(/\.00$/, "");

function price(p: HomePlan, billing: Billing): { amount: string; note: string } {
  if (p.monthlyUsd === 0) return { amount: money(0), note: "forever" };
  if (billing === "year" && p.annualUsd !== null) return { amount: money(Math.round((p.annualUsd / 12) * 100) / 100), note: `a month, ${money(p.annualUsd)} a year` };
  return { amount: p.monthlyUsd === null ? "-" : money(p.monthlyUsd), note: "a month" };
}

export function HomePlans({ plans, saving, columns, columnNotes, rows }: { plans: HomePlan[]; saving: string | null; columns: string[]; columnNotes: string[]; rows: ComparisonRow[] }) {
  const [billing, setBilling] = useState<Billing>("month");
  const hasAnnual = plans.some((p) => p.annualUsd !== null);
  return (
    <div>
      {hasAnnual && (
        <div className="mb-8 flex justify-center">
          <SegmentedControl<Billing> label="Billing period" value={billing} onChange={setBilling} options={[
            { value: "month", label: "Monthly" },
            { value: "year", label: <>Annual{saving && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${billing === "year" ? "bg-white/15 text-white" : "bg-success-bg text-success-ink"}`}>{saving}</span>}</> },
          ]} />
        </div>
      )}
      <ul className="mx-auto flex max-w-md flex-col gap-4 sm:max-w-none sm:flex-row sm:flex-wrap sm:justify-center">
        {plans.map((p) => {
          const pr = price(p, billing);
          return (
            <li key={p.key} className={`relative flex flex-col rounded-card border bg-surface p-6 sm:w-[calc(50%-0.5rem)] lg:w-[calc(25%-0.75rem)] ${p.highlighted ? "border-primary shadow-raised" : "border-line shadow-card"}`}>
              <h3 className="text-lg font-semibold text-ink">{p.name}</h3>
              {/* On the card's edge, so its price stays level with the others. */}
              {p.highlighted && <span className="absolute -top-3 left-6 flex"><PlanBadge>Recommended</PlanBadge></span>}
              <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-3xl font-semibold tracking-tight text-ink tabular-nums">{pr.amount}</span>
                <span className="type-support">{pr.note}</span>
              </p>
              <p className="type-support mt-2">{p.tagline}</p>
              <dl className="mt-5 flex-1 space-y-2 border-t border-line pt-4">
                {p.facts.map((f) => (
                  <div key={f.label} className="flex items-baseline justify-between gap-3 text-sm">
                    <dt className="text-ink-soft">{f.label}</dt>
                    <dd className="text-right font-semibold text-ink tabular-nums">{f.value.replace(SHARED, "")}</dd>
                  </div>
                ))}
              </dl>
              {p.facts.some((f) => f.value.endsWith(SHARED)) && <p className="type-caption mt-4">Shared by the whole team</p>}
            </li>
          );
        })}
      </ul>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink href="/register" size="lg">Start free</ButtonLink>
        <ButtonLink href="/pricing" variant="secondary" size="lg">See pricing and plans</ButtonLink>
      </div>
      <details className="group mt-10">
        <summary className="mx-auto flex w-fit cursor-pointer list-none items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-primary [&::-webkit-details-marker]:hidden">
          Compare every limit, stage by stage<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-6">
          <FeatureComparison caption="Plans compared by stage of a research project" columns={columns} columnNotes={columnNotes} rows={rows} highlightColumn={plans.findIndex((p) => p.highlighted)} />
        </div>
      </details>
    </div>
  );
}
