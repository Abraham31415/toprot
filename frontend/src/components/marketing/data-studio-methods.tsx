import { BarChart3 } from "lucide-react";
import { Card } from "@/components/ds/card";
import { IconWrapper } from "@/components/ds/icons";
import { METHODS } from "@/lib/datastudio/engine/registry";

// The analyses Data Studio offers, read from its own method registry so the list can never drift from the product.
// Used where a showcase would otherwise need a screenshot: there is no real Data Studio capture yet, and this is not dressed up as one.

const CATEGORIES = [...new Set(METHODS.map((m) => m.category))];

export function DataStudioMethods() {
  return (
    <Card as="section" className="!p-5 sm:!p-6">
      <div className="flex items-center gap-3">
        <IconWrapper icon={BarChart3} tone="teal" size="sm" />
        <h4 className="text-sm font-semibold text-ink">{METHODS.length} analyses in Data Studio</h4>
      </div>
      <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {CATEGORIES.map((c) => {
          const items = METHODS.filter((m) => m.category === c);
          return (
            <div key={c}>
              <dt className="type-eyebrow !text-[0.7rem]">{c}</dt>
              <dd className="type-caption mt-1">{items.map((m) => m.label).join(", ")}</dd>
            </div>
          );
        })}
      </dl>
      <p className="type-caption mt-5 border-t border-line pt-3">Available analyses depend on your plan.</p>
    </Card>
  );
}
