import type { ReactNode } from "react";
import { BookOpen, Check, ClipboardList, ExternalLink, FileSpreadsheet, FileText, Quote, Search, Sparkles } from "lucide-react";

// Small pieces of the product, drawn in ToProt's own styles, for the homepage cards. They show what a screen looks like with
// made-up data; the page says so under them. Nothing here is interactive.

function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div aria-hidden="true" className="min-w-0 rounded-card border border-line bg-canvas p-3.5 text-xs text-ink">
      <p className="mb-2.5 text-[0.65rem] font-semibold uppercase tracking-[0.08em] text-ink-muted">{label}</p>
      {children}
    </div>
  );
}

const STAGES = ["Study idea", "Protocol", "Data collection", "Analysis", "Dissertation", "Manuscript"];

/** A project's stages, three done and one under way. */
export function WorkflowMini() {
  return (
    <Frame label="Myopia study · stages">
      <ol className="grid gap-1.5">
        {STAGES.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            {i < 3 ? (
              <span className="grid h-4 w-4 flex-none place-items-center rounded-full bg-teal text-white"><Check className="h-2.5 w-2.5" strokeWidth={3} /></span>
            ) : (
              <span className={`h-4 w-4 flex-none rounded-full border-2 ${i === 3 ? "border-teal" : "border-line-strong"}`} />
            )}
            <span className={i > 3 ? "text-ink-muted" : "font-medium"}>{s}</span>
            {i === 3 && <span className="ml-auto rounded-full bg-teal/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-teal-ink">In progress</span>}
          </li>
        ))}
      </ol>
    </Frame>
  );
}

const FILES = [
  { name: "screening.csv", kind: "Dataset", icon: FileSpreadsheet },
  { name: "Screening questionnaire", kind: "Questionnaire", icon: ClipboardList },
  { name: "Study protocol", kind: "Document", icon: FileText },
  { name: "Filed papers", kind: "Library", icon: BookOpen },
];

/** One project's files of every kind in one list. */
export function FilesMini() {
  return (
    <Frame label="Myopia study · files">
      <ul className="grid gap-1.5">
        {FILES.map((f) => (
          <li key={f.name} className="flex min-w-0 items-center gap-2 rounded-control border border-line bg-surface px-2 py-1.5">
            <f.icon className="h-3.5 w-3.5 flex-none text-ink-muted" />
            <span className="min-w-0 truncate font-medium">{f.name}</span>
            <span className="ml-auto flex-none text-[0.65rem] text-ink-muted">{f.kind}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

/** A value taken from a PDF, with the quote it came from. */
export function QuoteMini() {
  return (
    <Frame label="Taken from a PDF">
      <div className="rounded-control border border-line bg-surface p-2.5">
        <p className="flex items-center justify-between gap-2">
          <span className="font-medium">Prevalence of myopia</span>
          <span className="font-semibold tabular-nums">9.4%</span>
        </p>
        <p className="mt-2 flex gap-1.5 border-l-2 border-teal pl-2 italic text-ink-soft"><Quote className="mt-0.5 h-3 w-3 flex-none text-ink-muted" />…myopia was found in 9.4% of the children examined…</p>
      </div>
      <p className="mt-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 font-medium text-teal-ink"><Check className="h-3.5 w-3.5" strokeWidth={2.5} />Quote found in the PDF</span>
        <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[0.65rem] text-ink-muted"><Sparkles className="h-3 w-3" />AI</span>
      </p>
    </Frame>
  );
}

const SOURCES = ["PubMed", "Europe PMC", "OpenAlex", "Semantic Scholar", "Crossref"];

/** One search sent to several databases, with the regional indexes linked. */
export function SearchMini() {
  return (
    <Frame label="Literature Explorer">
      <p className="flex items-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 py-1.5"><Search className="h-3.5 w-3.5 text-ink-muted" />myopia school children</p>
      <ul className="mt-2 flex flex-wrap gap-1">
        {SOURCES.map((s) => (
          <li key={s} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[0.65rem] font-medium"><Check className="h-2.5 w-2.5 text-teal-ink" strokeWidth={3} />{s}</li>
        ))}
      </ul>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.7rem] text-ink-soft">Also: <span className="inline-flex items-center gap-0.5 underline decoration-line-strong">Global Index Medicus<ExternalLink className="h-2.5 w-2.5" /></span><span className="inline-flex items-center gap-0.5 underline decoration-line-strong">AJOL<ExternalLink className="h-2.5 w-2.5" /></span></p>
    </Frame>
  );
}

/**
 * A sample size result as the Protocol Builder keeps it with an objective: Cochran's formula for one proportion with
 * p = 0.5, 95% confidence and a 5% margin gives 384.2, rounded up to 385; 10% non-response gives 385 / 0.9 = 427.8, so 428.
 */
export function SampleSizeMini() {
  return (
    <Frame label="Objective 1 · sample size">
      <p className="flex items-baseline gap-2"><span className="text-2xl font-semibold tabular-nums text-ink">428</span><span className="text-ink-muted">participants</span></p>
      <p className="mt-1 text-ink-soft">385 for 95% confidence, a 5% margin and an expected proportion of 50%, plus 10% for non-response.</p>
    </Frame>
  );
}
