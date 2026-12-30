import Link from "next/link";
import { ArrowRight, Check, Plus, type LucideIcon } from "lucide-react";
import { Container, Section } from "@/components/ds/layout";
import type { FeaturePage } from "@/lib/features/pages";

/** What a feature gives for free and what paid plans add, above the sign-up button. No amounts: the plans cover all of ToProt, and prices are on /pricing. */
export function PlanStrip({ page }: { page: Pick<FeaturePage, "name" | "plans"> }) {
  const side = (title: string, lines: string[], Icon: LucideIcon, mark: string) => (
    <div>
      <h3 className="type-card">{title}</h3>
      <ul className="mt-3 space-y-2">
        {lines.map((l) => <li key={l} className="flex items-start gap-2.5 text-[15px] leading-snug text-ink-soft"><Icon className={`mt-0.5 h-4 w-4 flex-none ${mark}`} strokeWidth={2.5} aria-hidden="true" />{l}</li>)}
      </ul>
    </div>
  );
  return (
    <Section labelledBy="plans-title">
      <Container>
        <h2 id="plans-title" className="sr-only">{page.name} on the free and paid plans</h2>
        <div className="mx-auto max-w-4xl rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
          <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {side("Free", page.plans.free, Check, "text-teal-ink")}
            <div className="border-t border-line pt-7 sm:border-l sm:border-t-0 sm:pl-10 sm:pt-0">{side("Paid plans add", page.plans.paid, Plus, "text-primary")}</div>
          </div>
          <p className="mt-6 border-t border-line pt-5"><Link href="/pricing" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">Compare plans<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></p>
        </div>
      </Container>
    </Section>
  );
}
