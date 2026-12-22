/** A plan allowance as a thin bar with "used of limit", and a message when it is full (PR 27). Works without JavaScript. */
export function UsageMeter({ label, used, max, full }: { label: string; used: number; max: number | null; full?: string | null }) {
  const pct = max === null || max <= 0 ? 0 : Math.min(100, Math.round((used / max) * 100));
  const tone = full ? "bg-amber-500" : pct >= 80 ? "bg-amber-400" : "bg-cobalt";
  return (
    <div className="min-w-0 text-xs">
      <div className="flex justify-between gap-2 text-navy/70">
        <span>{label}</span>
        <span>{used.toLocaleString("en-GB")}{max === null ? "" : ` of ${max.toLocaleString("en-GB")}`}</span>
      </div>
      {max !== null && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy/10" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={used}>
          <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      {full && <p className="mt-1 text-amber-800">{full}</p>}
    </div>
  );
}
