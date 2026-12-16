"use client";

import { useState } from "react";
import { ButtonLink } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { ICONS, IconWrapper } from "@/components/ds/icons";
import { PlanBadge, PricingCard, SegmentedControl } from "@/components/ds/pricing";
import { formatMoney } from "@/lib/billing/catalog";

// The plan cards and the Teams offer, with a Monthly / Annual switch. Everything shown comes from the server as data (prices, figures,
// what each plan adds), so this component only chooses which price to show.

export type PlanOffer = {
  key: string; name: string; tagline: string; audience: "individual" | "team";
  monthlyUsd: number | null; annualUsd: number | null;
  figures: { value: string; label: string }[];
  buildsOn: string | null; adds: string[];
  cta: { href: string; label: string; primary: boolean };
  highlighted: boolean;
  /** Teams only: "for 3 seats" and the price of an extra seat. */
  seats?: { base: number; extra: string | null };
};

type Billing = "month" | "year";

/** "US$7.99", and "US$0" or "US$25" for whole amounts. */
const money = (n: number) => formatMoney(n, "USD").replace(/\.00$/, "");

function priceFor(p: PlanOffer, billing: Billing): { price: string; note: string } {
  if (p.monthlyUsd === 0 && p.annualUsd === null) return { price: money(0), note: "No payment details needed" };
  if (billing === "year" && p.annualUsd !== null) return { price: money(Math.round((p.annualUsd / 12) * 100) / 100), note: `${money(p.annualUsd)} billed once a year` };
  if (p.monthlyUsd === null) return { price: "-", note: "Price not set" };
  return { price: money(p.monthlyUsd), note: billing === "year" ? "Billed monthly; no annual option" : "Billed monthly" };
}

export function PlanPicker({ plans, saving, footnote }: { plans: PlanOffer[]; saving: string | null; footnote: string }) {
  const [billing, setBilling] = useState<Billing>("month");
  const individual = plans.filter((p) => p.audience === "individual");
  const team = plans.find((p) => p.audience === "team");
  const hasAnnual = plans.some((p) => p.annualUsd !== null);

  return (
    <div>
      {hasAnnual && (
        <div className="mb-10 flex flex-col items-center gap-2">
          <SegmentedControl<Billing> label="Billing period" value={billing} onChange={setBilling} options={[
            { value: "month", label: "Monthly" },
            { value: "year", label: <>Annual{saving && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${billing === "year" ? "bg-white/15 text-white" : "bg-success-bg text-success-ink"}`}>{saving}</span>}</> },
          ]} />
          <p className="type-caption min-h-[1.125rem]" aria-live="polite">{billing === "year" ? "Paid once a year. AI credits still arrive every month." : saving ? "Pay yearly and spend less." : ""}</p>
        </div>
      )}

      <ul className={`mx-auto grid max-w-md gap-6 lg:max-w-none ${individual.length >= 3 ? "lg:grid-cols-3" : "lg:mx-auto lg:max-w-4xl lg:grid-cols-2"}`}>
        {individual.map((p) => {
          const { price, note } = priceFor(p, billing);
          return (
            <li key={p.key}>
              <PricingCard
                name={p.name} description={p.tagline} price={price} period={p.monthlyUsd === 0 && p.annualUsd === null ? "forever" : "per month"} priceNote={note}
                highlighted={p.highlighted} badge={p.highlighted ? <PlanBadge>Recommended</PlanBadge> : undefined}
                cta={<ButtonLink href={p.cta.href} variant={p.cta.primary ? "primary" : "secondary"} size="lg" className="w-full">{p.cta.label}</ButtonLink>}
                figures={p.figures} featuresTitle={p.buildsOn ? `Everything in ${p.buildsOn}, plus:` : "Includes:"} features={p.adds}
              />
            </li>
          );
        })}
      </ul>

      {team && <TeamOffer plan={team} billing={billing} />}

      <p className="type-caption mx-auto mt-8 max-w-2xl text-center">{footnote}</p>
    </div>
  );
}

/** Teams is bought by a team owner for a group, so it sits apart from the personal plans, full width. */
function TeamOffer({ plan, billing }: { plan: PlanOffer; billing: Billing }) {
  const { price, note } = priceFor(plan, billing);
  return (
    <Card padding="lg" className="mx-auto mt-6 max-w-md !p-0 lg:max-w-none">
      <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col p-7 lg:border-r lg:border-line lg:p-9">
          <div className="flex items-center gap-3">
            <IconWrapper icon={ICONS.collaboration} tone="teal" size="sm" />
            <p className="type-eyebrow">For research groups</p>
          </div>
          <h3 className="mt-4 text-2xl font-semibold tracking-tight text-ink">{plan.name}</h3>
          <p className="type-support mt-2">{plan.tagline}</p>
          <p className="mt-6 flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-[2.5rem] font-semibold leading-none tracking-tight text-ink tabular-nums">{price}</span>
            <span className="type-support">per month{plan.seats ? ` for ${plan.seats.base} seats` : ""}</span>
          </p>
          <p className="type-caption mt-2">{note}{plan.seats?.extra ? `. ${plan.seats.extra}.` : ""}</p>
          <div className="mt-6">
            <ButtonLink href={plan.cta.href} variant={plan.cta.primary ? "primary" : "secondary"} size="lg" className="w-full sm:w-auto">{plan.cta.label}</ButtonLink>
          </div>
        </div>
        <div className="border-t border-line p-7 lg:border-t-0 lg:p-9">
          <ul className="grid grid-cols-2 gap-3">
            {plan.figures.map((f) => (
              <li key={f.label} className="rounded-control bg-canvas px-3.5 py-3">
                <span className="block text-xl font-semibold tracking-tight text-ink tabular-nums">{f.value}</span>
                <span className="type-caption mt-0.5 block">{f.label}</span>
              </li>
            ))}
          </ul>
          <p className="mt-7 text-sm font-semibold text-ink">{plan.buildsOn ? `Everything in ${plan.buildsOn}, plus:` : "Includes:"}</p>
          <ul className="mt-3 grid gap-x-6 gap-y-3 lg:grid-cols-2">
            {plan.adds.map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-sm leading-5 text-ink-soft"><ICONS.check className="mt-0.5 h-4 w-4 flex-none text-teal-ink" strokeWidth={2.25} aria-hidden="true" /><span>{f}</span></li>
            ))}
          </ul>
          <p className="type-caption mt-7">A Teams plan pays for the team&apos;s seats and shared AI credits. Members keep their own personal plan for their own projects.</p>
        </div>
      </div>
    </Card>
  );
}
