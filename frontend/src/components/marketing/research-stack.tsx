// The five stages of a study as stacked sheets, first at the base. The labels are HTML, not SVG text, so they stay readable on a phone.
// The gap between sheets is drawn in the soft colour, so place it on a bg-soft surface.
const STAGES = [
  { label: "Manuscript", y: 122, fill: "var(--color-surface)" },
  { label: "Dissertation", y: 198, fill: "var(--color-teal)" },
  { label: "Data and analysis", y: 274, fill: "#9db0fb" },
  { label: "Protocol", y: 350, fill: "var(--color-cobalt)" },
  { label: "Research project", y: 426, fill: "var(--color-navy)" },
];
const HEIGHT = 540;
const sheet = (y: number) => `M234 ${y - 100}L448 ${y}L234 ${y + 100}L20 ${y}Z`;

export function ResearchStack({ className = "" }: { className?: string }) {
  return (
    <div role="img" aria-label="The five stages of a study as stacked sheets, from the research project at the base through protocol, data and analysis, and dissertation to the manuscript on top" className={`relative ${className}`}>
      <svg viewBox={`0 0 468 ${HEIGHT}`} className="block h-auto w-[60%] sm:w-[68%]" strokeLinejoin="round" aria-hidden="true">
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
        <span key={s.label} aria-hidden="true" style={{ top: `${(s.y / HEIGHT) * 100}%` }}
          className="absolute left-[60%] flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-navy sm:left-[68%] sm:gap-3 sm:text-base lg:gap-2 lg:text-[15px] xl:gap-3 xl:text-base">
          <span className="h-px w-2.5 bg-navy sm:w-7 lg:w-4 xl:w-7" />{s.label}
        </span>
      ))}
    </div>
  );
}
