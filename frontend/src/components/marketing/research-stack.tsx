// The five stages of a study as stacked sheets, first at the base. The labels are HTML, not SVG text, so they stay readable on a phone.
// They follow the width of the graphic, not the screen: a narrow one shows the stage names, a wider one adds a short note under each.
// The gap between sheets is drawn in the soft colour, so place it on a bg-soft surface.
const STAGES = [
  { label: "Manuscript", note: "Your article", y: 122, fill: "var(--color-surface)" },
  { label: "Dissertation", note: "Results by objective", y: 198, fill: "var(--color-teal)" },
  { label: "Data and analysis", note: "Forms and statistics", y: 274, fill: "#9db0fb" },
  { label: "Protocol", note: "Methods and ethics", y: 350, fill: "var(--color-cobalt)" },
  { label: "Research project", note: "Your idea and papers", y: 426, fill: "var(--color-navy)" },
];
const HEIGHT = 540;
const sheet = (y: number) => `M234 ${y - 100}L448 ${y}L234 ${y + 100}L20 ${y}Z`;

export function ResearchStack({ className = "" }: { className?: string }) {
  return (
    <div role="img" aria-label="The five stages of a study as stacked sheets, from the research project at the base through protocol, data and analysis, and dissertation to the manuscript on top" className={`@container relative ${className}`}>
      <svg viewBox={`0 0 468 ${HEIGHT}`} className="block h-auto w-[60%] @lg:w-[62%]" strokeLinejoin="round" aria-hidden="true">
        {[...STAGES].reverse().map((s) => (
          <g key={s.label}>
            <path d={sheet(s.y)} fill="var(--color-soft)" stroke="var(--color-soft)" strokeWidth="34" />
            <path d={sheet(s.y)} fill={s.fill} stroke={s.fill} strokeWidth="20" />
          </g>
        ))}
        <g transform="matrix(1.07 0.5 -1.07 0.5 234 22)">
          <g fill="var(--color-navy)"><rect x="28" y="28" width="104" height="11" rx="5.5" /><rect x="28" y="52" width="70" height="11" rx="5.5" /></g>
          <g fill="#b9c7e4">
            <rect x="28" y="84" width="144" height="6" rx="3" /><rect x="28" y="100" width="144" height="6" rx="3" />
            <rect x="28" y="116" width="144" height="6" rx="3" /><rect x="28" y="132" width="92" height="6" rx="3" />
          </g>
          <g fill="var(--color-teal)"><rect x="28" y="176" width="18" height="14" /><rect x="52" y="164" width="18" height="26" /><rect x="76" y="154" width="18" height="36" /></g>
        </g>
      </svg>
      {STAGES.map((s) => (
        <div key={s.label} aria-hidden="true" style={{ top: `${(s.y / HEIGHT) * 100}%` }} className="absolute left-[60%] flex -translate-y-1/2 items-center whitespace-nowrap @lg:left-[62%]">
          <span className="h-px w-2.5 bg-navy/30 @[26rem]:w-4 @lg:w-6" />
          <span className="h-2 w-2 flex-none rounded-full ring-1 ring-navy/25" style={{ background: s.fill }} />
          <span className="ml-2 @lg:ml-3">
            <span className="block text-[13px] font-semibold leading-tight tracking-tight text-navy @[26rem]:text-sm @[26rem]:leading-tight @lg:text-[15px]">{s.label}</span>
            <span className="mt-0.5 hidden text-xs leading-tight text-ink-soft @[26rem]:block">{s.note}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
