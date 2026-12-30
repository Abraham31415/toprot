"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatMoney, type Catalog } from "@/lib/billing/catalog";
import { RECOMMENDED_PLAN, type PlanCard } from "@/lib/billing/plan-display";
import { shortPlanName as short } from "@/lib/billing/plan-name";
import { PLAN_KEYS, type PlanKey } from "@/lib/datastudio/entitlements";
import { Hint } from "@/components/ds/hint";
import { ButtonLogo } from "@/components/brand/button-logo";
import { cancelRenewal, previewUpgrade, resumeRenewal, startCheckout, upgradePlan, type UpgradeQuote } from "./actions";

const primary = "inline-flex items-center justify-center gap-2 rounded-md bg-cobalt px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-cobalt-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-md border border-navy/25 bg-white px-4 py-2.5 text-sm font-medium text-navy hover:border-cobalt focus:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

function Check() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 flex-none text-teal-ink" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l3.5 3.5L16 6" /></svg>
  );
}
function Lock() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 flex-none" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 016 0V9" /></svg>
  );
}
function Badge({ children, tone = "navy" }: { children: React.ReactNode; tone?: "navy" | "good" | "gold" }) {
  const t = tone === "good" ? "bg-teal/10 text-teal-ink" : tone === "gold" ? "bg-gold/15 text-[#8a5d1c]" : "bg-navy/5 text-navy/75";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
}

export function PurchasePanel({ catalog, cards, ready, readyMessage, currentPlanKey, canRenewNow, nextRenewal, windowDays, providerName, autoRenews, processorNote, canCancel, managed, renewalCancelled, currentInterval, isSubscriber }: {
  catalog: Catalog; cards: PlanCard[]; ready: boolean; readyMessage: string; currentPlanKey: string;
  /** The current paid plan may be renewed now (inside the renewal window, or not yet paid). */
  canRenewNow: boolean; nextRenewal: string | null; windowDays: number;
  providerName: string; autoRenews: boolean; processorNote: string; canCancel: boolean;
  /** The current plan renews automatically at the provider and has not been cancelled. */
  managed: boolean;
  /** The current plan renews at the provider but is set to end at the end of the paid period; the renewal can be resumed. */
  renewalCancelled: boolean;
  /** Billing interval of the current paid plan. An upgrade in place keeps it. */
  currentInterval: "month" | "year";
  isSubscriber: boolean;
}) {
  const [currency, setCurrency] = useState(catalog.currencies[0] ?? "USD");
  // Messages are shown next to the control that caused them: `at` is a plan key, or "pack:<key>" for a credit pack.
  const [error, setError] = useState<{ at: string; text: string } | null>(null);
  const [notice, setNotice] = useState<{ at: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "cancel" } | { kind: "upgrade"; quote: UpgradeQuote } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [interval, setBillingInterval] = useState<"month" | "year">(isSubscriber ? currentInterval : "month");
  const [, start] = useTransition();
  const priceIn = (prices: { currency: string; amount: number }[]) => prices.find((p) => p.currency === currency);
  const onPaid = currentPlanKey !== "free";
  const rank = (k: string) => PLAN_KEYS.indexOf(k as PlanKey);
  const per = (i: "month" | "year") => (i === "year" ? "a year" : "a month");
  const reset = () => { setError(null); setNotice(null); };

  // Best value: the pack with the lowest price per 1,000 credits in the chosen currency.
  const perK = catalog.packs.map((k) => { const p = priceIn(k.prices); return { key: k.key, per: p ? p.amount / (k.credits / 1000) : null, currency: p?.currency }; });
  const bestKey = perK.filter((x) => x.per !== null).sort((a, b) => (a.per ?? 0) - (b.per ?? 0))[0]?.key;

  // Busy states are set before the transition starts: an update made inside it is not drawn until the server answers, so the button would look idle.
  const cancel = () => {
    reset(); setBusy("cancel");
    start(async () => {
      const r = await cancelRenewal();
      setBusy(null); setConfirm(null);
      if (r.error) setError({ at: currentPlanKey, text: r.error });
      else setNotice({ at: currentPlanKey, text: `Renewal cancelled. You keep your plan until ${nextRenewal ?? "the end of the period you paid for"}, and nothing more is charged.` });
    });
  };

  const resume = () => {
    reset(); setBusy("resume");
    start(async () => {
      const r = await resumeRenewal();
      setBusy(null);
      if (r.error) setError({ at: currentPlanKey, text: r.error });
      else setNotice({ at: currentPlanKey, text: "Renewal turned back on. Your plan renews automatically again." });
    });
  };

  // An upgrade in place: first show what it costs now, then charge only once the person confirms.
  const askUpgrade = (key: string) => {
    reset(); setConfirm(null); setBusy(`preview:${key}`);
    start(async () => {
      const r = await previewUpgrade(key);
      setBusy(null);
      if (r.quote) setConfirm({ kind: "upgrade", quote: r.quote }); else setError({ at: key, text: r.error ?? "Something went wrong." });
    });
  };
  const upgrade = (q: UpgradeQuote) => {
    reset(); setBusy(`upgrade:${q.planKey}`);
    start(async () => {
      const r = await upgradePlan(q.planKey);
      setBusy(null); setConfirm(null);
      if (r.error) setError({ at: q.planKey, text: r.error });
      else setNotice({ at: q.planKey, text: r.status === "upgraded" ? `You are now on ${short(q.planName)}. Your extra credits for this month are ready to use.` : `Your payment is being confirmed. You move to ${short(q.planName)} as soon as it is, usually within a minute; refresh this page to see it.` });
    });
  };

  const go = (kind: "subscription" | "pack", key: string) => {
    reset(); setBusy(`${kind}:${key}`);
    start(async () => {
      const r = await startCheckout(kind, key, currency, kind === "pack" ? "month" : interval);
      if (r.url) { window.location.assign(r.url); return; }
      setBusy(null);
      setError({ at: kind === "pack" ? `pack:${key}` : key, text: r.error ?? "Something went wrong." });
    });
  };

  /** Why a plan cannot be bought right now, or null when it can. The database applies the same rules (billing_create_payment, billing_plan_change_quote). */
  const blocker = (c: PlanCard): string | null => {
    if (managed) {
      if (c.key === currentPlanKey) return "Your plan renews automatically, so there is nothing to buy.";
      if (rank(c.key) < rank(currentPlanKey)) return `To move to ${short(c.name)}, cancel the renewal of your current plan. You can subscribe to ${short(c.name)} once it ends${nextRenewal ? ` on ${nextRenewal}` : ""}.`;
      if (interval !== currentInterval) return `An upgrade keeps your ${currentInterval === "year" ? "annual" : "monthly"} billing. Choose ${currentInterval === "year" ? "Annual" : "Monthly"} above to see its price.`;
      return null;
    }
    if (onPaid && rank(c.key) < rank(currentPlanKey)) return nextRenewal ? `A downgrade can be bought once your current plan ends on ${nextRenewal}.` : "A downgrade can be bought once your current plan ends.";
    if (c.key === currentPlanKey && !canRenewNow) return nextRenewal ? `Your plan is paid until ${nextRenewal}.${autoRenews ? "" : ` You can renew in the last ${windowDays} days.`}` : "Your plan is already paid for.";
    return null;
  };
  // Plans that cannot be bought yet are not shown at all, so everything below is purchasable.
  const individual = cards.filter((c) => c.audience === "individual" && (c.key === "free" || c.purchasable));
  const team = cards.find((c) => c.audience === "team" && c.purchasable);
  const hasAnnual = individual.some((c) => catalog.plans.find((p) => p.key === c.key)?.annualPrices?.some((x) => x.currency === currency));
  const yearly = interval === "year" && hasAnnual;

  return (
    <section aria-labelledby="buy-h" className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="buy-h" className="text-lg font-semibold text-navy">Plans and credit packs</h2>
          <p className="mt-0.5 text-sm text-navy/65">Pick the plan that fits your research. Upgrade at any time; a downgrade starts when your paid period ends.</p>
        </div>
        {catalog.currencies.length > 1 && (
          <label className="text-xs text-navy/70">Pay in{" "}
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="rounded-md border border-navy/25 bg-white px-2 py-1 text-sm text-navy">{catalog.currencies.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>
        )}
      </div>

      {hasAnnual && (
        <div role="radiogroup" aria-label="Billing period" className="mt-4 inline-flex rounded-md border border-navy/25 bg-white p-0.5 text-sm">
          {(["month", "year"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={interval === v} onClick={() => setBillingInterval(v)}
              className={`rounded px-3 py-1.5 font-medium ${interval === v ? "bg-cobalt text-white" : "text-navy/75 hover:text-navy"}`}>
              {v === "month" ? "Monthly" : "Annual"}
            </button>
          ))}
        </div>
      )}
      {yearly && <p className="mt-2 text-xs text-navy/65">Annual plans are paid once a year. Your AI credits still arrive every month and reset each month.</p>}

      {!ready && <p role="status" className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{readyMessage} You can see the plans below, but they cannot be bought yet.</p>}

      <div className={`mt-4 grid gap-4 ${individual.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        {individual.map((c) => {
          const plan = catalog.plans.find((p) => p.key === c.key);
          const price = c.key === "free" || !plan ? null : priceIn(yearly ? plan.annualPrices ?? [] : plan.prices);
          const mine = c.key === currentPlanKey;
          const why = c.key === "free" ? null : blocker(c);
          const up = rank(c.key) > rank(currentPlanKey);
          const quote = confirm?.kind === "upgrade" && confirm.quote.planKey === c.key ? confirm.quote : null;
          const confirmingHere = !!quote || (confirm?.kind === "cancel" && mine);
          return (
            <div key={c.key} className={`flex flex-col rounded-xl bg-white p-5 ${mine ? "border-2 border-teal" : c.key === RECOMMENDED_PLAN && !onPaid ? "border-2 border-cobalt" : "border border-line"}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-navy">{c.name}</h3>
                {mine ? <Badge tone="good">Your plan</Badge> : c.key === RECOMMENDED_PLAN && !onPaid ? <Badge tone="gold">Recommended</Badge> : null}
              </div>
              {c.key === "free"
                ? <p className="mt-2 text-3xl font-semibold text-navy">{formatMoney(0, currency)}<span className="ml-1 text-sm font-normal text-navy/60">forever</span></p>
                : price ? <p className="mt-2 text-3xl font-semibold text-navy">{formatMoney(price.amount, price.currency)}<span className="ml-1 text-sm font-normal text-navy/60">{yearly ? "per year" : "per month"}</span></p>
                : <p className="mt-2 text-sm text-navy/65">Not available in {currency}.</p>}
              <p className="mt-1 text-sm text-navy/70">{c.tagline}</p>
              <ul className="mt-4 space-y-2 text-sm text-navy/80">
                {[c.credits, c.projects, `Data Studio: ${c.statistics.charAt(0).toLowerCase()}${c.statistics.slice(1)}`].map((b) => <li key={b} className="flex gap-2"><Check /><span>{b}</span></li>)}
              </ul>
              {c.key !== "free" && (
                <div className="mt-auto pt-4">
                  <div className="flex flex-wrap items-center gap-3">
                    {mine && renewalCancelled ? (
                      <button type="button" className={primary} disabled={!ready || !!busy} onClick={resume}>{busy === "resume" ? <><ButtonLogo variant="dark" />Resuming...</> : "Resume renewal"}</button>
                    ) : (
                      <button type="button" className={mine || up ? primary : secondary} disabled={!ready || !price || !!why || !!busy || confirmingHere} onClick={() => (managed && up ? askUpgrade(c.key) : go("subscription", c.key))}>
                        {busy === `subscription:${c.key}` ? <><ButtonLogo variant={mine || up ? "dark" : "light"} />Opening checkout...</> : busy === `preview:${c.key}` ? <><ButtonLogo variant={mine || up ? "dark" : "light"} />Checking the price...</> : mine ? (managed ? "Your current plan" : autoRenews ? "Resubscribe" : yearly ? "Renew for one year" : "Renew for one month") : up ? `${onPaid ? "Upgrade to" : "Subscribe to"} ${short(c.name)}` : `Switch to ${short(c.name)}`}
                      </button>
                    )}
                    {mine && canCancel && !confirmingHere && <button type="button" className={secondary} disabled={!!busy} onClick={() => { reset(); setConfirm({ kind: "cancel" }); }}>Cancel renewal</button>}
                  </div>
                  {why && !(mine && renewalCancelled) && <p className="mt-2 text-xs text-navy/60">{why}</p>}
                  {mine && renewalCancelled && <p className="mt-2 text-xs text-navy/60">Your renewal is cancelled, so this plan ends{nextRenewal ? ` on ${nextRenewal}` : " at the end of the paid period"}. Resume it to keep the plan without a gap.</p>}

                  {confirm?.kind === "cancel" && mine && (
                    <div role="group" aria-label="Confirm cancelling the renewal" className="mt-3 rounded-lg border border-line bg-paper p-3 text-sm text-navy">
                      <p>Stop the automatic renewal? You keep {short(c.name)} until {nextRenewal ?? "the end of the period you paid for"}, and nothing more is charged. You can turn the renewal back on until then.</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className={primary} disabled={!!busy} onClick={cancel}>{busy === "cancel" ? <><ButtonLogo variant="dark" />Cancelling...</> : "Yes, stop the renewal"}</button>
                        <button type="button" className={secondary} disabled={!!busy} onClick={() => setConfirm(null)}>Keep my plan renewing</button>
                      </div>
                    </div>
                  )}

                  {quote && (
                    <div role="group" aria-label={`Confirm the upgrade to ${short(c.name)}`} className="mt-3 rounded-lg border border-line bg-paper p-3 text-sm text-navy">
                      <p>
                        Upgrade to {short(quote.planName)} now? You pay {quote.exact ? "" : "about "}<strong>{formatMoney(quote.charge, quote.currency)}</strong> today for the rest of your current billing period
                        {quote.exact ? (quote.tax ? `, including ${formatMoney(quote.tax, quote.currency)} tax` : "") : ", plus any tax"}, with the payment method you subscribed with.
                        {" "}After that it renews at {formatMoney(quote.newPrice, quote.currency)} {per(quote.interval)}{nextRenewal ? ` from ${nextRenewal}` : ""}. Your billing date stays the same.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className={primary} disabled={!!busy} onClick={() => upgrade(quote)}>{busy === `upgrade:${c.key}` ? <><ButtonLogo variant="dark" />Upgrading...</> : `Confirm and pay`}</button>
                        <button type="button" className={secondary} disabled={!!busy} onClick={() => setConfirm(null)}>Not now</button>
                      </div>
                    </div>
                  )}

                  {error?.at === c.key && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error.text}</p>}
                  {notice?.at === c.key && <p role="status" className="mt-3 rounded-md bg-teal/10 px-3 py-2 text-sm text-teal-ink">{notice.text}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Hint className="mt-3" label="How plans and credits work">
        {individual.map((c) => <p key={c.key}><span className="font-medium">{c.name}:</span> {c.renewal}.</p>)}
        <p>{autoRenews ? "Paid plans renew automatically until you cancel. Cancel any time and keep your plan until the end of the period you paid for. Upgrading a plan that renews automatically takes effect at once: you pay the difference for the rest of the current period, and your billing date stays the same." : "Each month is a separate payment. Nothing renews automatically, and you are not charged unless you complete a payment."}</p>
      </Hint>

      {team && (
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-white p-5">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2"><h3 className="text-base font-semibold text-navy">{team.name}</h3></div>
            <p className="mt-1 text-sm text-navy/75">{team.price} {team.period}, with shared AI credits.</p>
            <Hint className="mt-2" label="What Teams includes">
              <p>{team.seats}. {team.credits}.</p>
              <p>{team.collaboration}. Every Data Studio method, the same as Advanced.</p>
              <p>A team owner subscribes for the team from the team&apos;s billing page. It does not change your personal plan or your personal credits.</p>
            </Hint>
          </div>
          <Link href="/teams" className={secondary}>Go to teams</Link>
        </div>
      )}

      <div id="credits" className="mt-8 scroll-mt-20">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-navy">Extra AI credits</h3>
          <Badge>Paid subscribers</Badge>
        </div>
        <p className="mt-1 text-sm text-navy/65">Top-ups for when your plan credits run out.</p>
        <Hint className="mt-1"><p>Plan credits are used first, then purchased credits, earliest expiry first.</p></Hint>

        {!isSubscriber && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-gold/50 bg-gold/10 px-3 py-2.5 text-sm text-[#6f4a14]">
            <Lock />
            <p>Credit packs are for active paid subscribers. Subscribe to Pro or Advanced above to unlock them.</p>
          </div>
        )}

        <ul className="mt-3 grid gap-3 sm:grid-cols-3">
          {catalog.packs.map((k) => {
            const p = priceIn(k.prices);
            const per = perK.find((x) => x.key === k.key);
            const locked = !isSubscriber;
            return (
              <li key={k.key} className={`flex flex-col rounded-xl border border-line bg-white p-4 ${locked ? "opacity-80" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xl font-semibold text-navy">{k.credits.toLocaleString()}<span className="ml-1 text-sm font-normal text-navy/60">credits</span></p>
                  {k.key === bestKey && catalog.packs.length > 1 && <Badge tone="good">Best value</Badge>}
                </div>
                <p className="mt-1 text-lg text-navy">{p ? formatMoney(p.amount, p.currency) : <span className="text-sm text-navy/60">Not available in {currency}</span>}</p>
                {p && per?.per != null && per.currency && <p className="text-xs text-navy/60">{formatMoney(per.per, per.currency)} per 1,000 credits</p>}
                <p className="mt-2 text-xs text-navy/60">Expire {k.expiryDays} days after purchase.</p>
                <button type="button" className={`${secondary} mt-3 w-full`} disabled={!ready || !p || locked || !!busy} onClick={() => go("pack", k.key)}>
                  {busy === `pack:${k.key}` ? <><ButtonLogo />Opening checkout...</> : locked ? "Subscription required" : "Buy credits"}
                </button>
              </li>
            );
          })}
        </ul>
        {error?.at.startsWith("pack:") && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error.text}</p>}
      </div>

      <p className="mt-4 text-xs text-navy/60">
        {processorNote} {providerName === "Flutterwave" ? (currency === "UGX" ? "Mobile Money (MTN and Airtel) is paid in UGX and is a one-off payment for each month or pack. " : "To pay with Ugandan Mobile Money, choose UGX when it is offered. ") : "Prices are shown before any tax; tax is added at checkout where it applies. "}
        Credits and plans are added only after the payment has been confirmed with the payment provider, which normally takes a moment.
      </p>
    </section>
  );
}
