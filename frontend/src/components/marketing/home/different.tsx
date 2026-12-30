import { ArrowUpRight, Check, Copy, FileText, Fingerprint, LockOpen, Search, ShieldCheck, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Visual } from "@/components/marketing/features/kit";
import { BEYOND, FOLDERS, READ, WHERE } from "@/lib/features/demo/pictures";
import { CardLink, LIFTS } from "./card-link";
import { THREAD } from "./motion";

// Why ToProt is different: four cards of a picture and one sentence each (lib/features/demo/pictures.ts holds what they show).

const PAPER = "font-[Times_New_Roman,Times,serif]";
const CARD = "min-w-0 border border-line bg-surface text-ink";
const n = (v: number) => v.toLocaleString("en-GB");

// --- What the assistant reads from a PDF, tied to the sentence it came from ------------------------------------------------------------------

const Verified = () => (
  <Visual label={`A page of a PDF with one sentence marked: "${READ.quote}" Beside it, the evidence table holds "${READ.value}" under ${READ.column}, with that sentence and its page.`} className="grid items-center sm:grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)]">
    <div className={`rounded-[4px] px-5 py-6 text-[13px] leading-relaxed shadow-raised max-sm:py-4 ${CARD} ${PAPER}`}>
      <p className="mb-2 text-center text-sm font-bold max-sm:hidden">Abstract</p>
      <p><span className="text-ink-muted max-sm:hidden">{READ.before}</span><span className="bg-teal/25 box-decoration-clone px-0.5 text-sm font-bold">{READ.quote}</span><span className="text-ink-muted">{READ.after}</span></p>
    </div>
    <span className={`relative h-[3px] max-sm:mx-auto max-sm:h-6 max-sm:w-[3px] ${THREAD}`}><span className={`absolute -left-1 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full max-sm:-left-[3.5px] max-sm:top-0 ${THREAD}`} /><span className={`absolute -right-1 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full max-sm:-right-[3.5px] max-sm:top-full ${THREAD}`} /></span>
    <div className={`rounded-card shadow-raised ${CARD}`}>
      <p className="flex items-center justify-between gap-2 border-b border-line bg-canvas px-4 py-2.5 text-[13px] font-semibold rounded-t-card">{READ.column}<span className="inline-flex items-center gap-1 rounded-full bg-success-bg px-2 py-0.5 text-xs font-medium text-success-ink"><Check className="h-3 w-3" strokeWidth={3} />Used</span></p>
      <div className="p-4">
        <p className="text-base font-semibold leading-snug">{READ.value}</p>
        <p className="mt-3 border-l-[3px] border-teal pl-3 text-[13px] leading-snug text-ink-soft">&ldquo;{READ.quote}&rdquo;</p>
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft"><FileText className="h-3.5 w-3.5" />PDF page {READ.page}</p>
      </div>
    </div>
  </Visual>
);

// --- Who wrote the papers a search finds -----------------------------------------------------------------------------------------------------

/** One dot for every ten papers, filled column by column: East Africa, then the rest of Africa, then everywhere else. */
function Authors() {
  const ROWS = 14, STEP = 9, dots = (papers: number) => Math.round(papers / 10), all = dots(WHERE.papers), columns = Math.ceil(all / ROWS);
  const zone = (papers: number, className: string, id: string) => { const d = dots(papers), full = Math.floor(d / ROWS); return <><pattern id={id} width={STEP} height={STEP} patternUnits="userSpaceOnUse"><circle cx={STEP / 2} cy={STEP / 2} r="3" className={className} /></pattern><rect width={full * STEP} height={ROWS * STEP} fill={`url(#${id})`} /><rect x={full * STEP} width={STEP} height={(d % ROWS) * STEP} fill={`url(#${id})`} /></>; };
  return (
    <Visual label={`A search for "${WHERE.keywords}" on ${WHERE.on} found ${n(WHERE.papers)} papers. ${n(WHERE.africa)} have an author in Africa, and ${n(WHERE.east)} of those in East Africa.`}>
      <p className={`flex h-10 items-center gap-2 rounded-control px-3 text-[13px] shadow-card ${CARD}`}><Search className="h-4 w-4 flex-none text-accent-ocean" />{WHERE.keywords}<span className="ml-auto tabular-nums text-ink-muted">{n(WHERE.papers)} papers</span></p>
      <svg viewBox={`0 0 ${columns * STEP} ${ROWS * STEP}`} className="mt-4 w-full">
        {zone(WHERE.papers, "fill-accent-ocean/20", "elsewhere")}{zone(WHERE.africa, "fill-accent-ocean", "africa")}{zone(WHERE.east, "fill-teal", "east")}
      </svg>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-accent-ocean" /><b className="font-semibold tabular-nums">{n(WHERE.africa)}</b> with authors in Africa</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-teal" /><b className="font-semibold tabular-nums">{n(WHERE.east)}</b> in East Africa</span>
      </p>
      <p className="mt-4 flex flex-wrap gap-1.5">{BEYOND.map((b) => <span key={b} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${CARD}`}>{b}<ArrowUpRight className="h-3 w-3 text-ink-muted" /></span>)}</p>
    </Visual>
  );
}

// --- What a reference goes through -----------------------------------------------------------------------------------------------------------

const CHECKS: { icon: LucideIcon; text: string }[] = [
  { icon: Fingerprint, text: "Details from its DOI" }, { icon: ShieldCheck, text: "Not retracted" }, { icon: Copy, text: "Not a duplicate" }, { icon: LockOpen, text: "Free full text" },
];
const References = () => (
  <Visual label={`A sample reference and what is checked for it: ${CHECKS.map((c) => c.text.toLowerCase()).join(", ")}.`}>
    <div className="relative">
      <span className="absolute inset-x-6 -top-2.5 h-8 rounded-card border border-line bg-surface/50" /><span className="absolute inset-x-3 -top-[5px] h-8 rounded-card border border-line bg-surface/75" />
      <div className={`relative rounded-card px-4 py-3.5 shadow-raised ${CARD}`}>
        <p className={`text-[15px] leading-snug ${PAPER}`}>Example A, Sample B. Myopia among school children: a sample reference. <i>Sample Journal of Demonstrations</i>. 2024;12(3):45-67.</p>
      </div>
    </div>
    <ul className="mt-3 grid grid-cols-2 gap-2">
      {CHECKS.map((c) => <li key={c.text} className={`flex items-center gap-2.5 rounded-control px-3 py-2.5 text-[13px] font-medium leading-tight shadow-card ${CARD}`}><c.icon className="h-[18px] w-[18px] flex-none text-accent-violet" strokeWidth={1.8} /><span className="min-w-0 flex-1">{c.text}</span><Check className="h-4 w-4 flex-none text-success-ink" strokeWidth={2.6} /></li>)}
    </ul>
  </Visual>
);

// --- The project's folders -------------------------------------------------------------------------------------------------------------------

const KIND: Record<string, string> = { docx: "bg-primary", ris: "bg-accent-violet", bib: "bg-accent-violet", xlsx: "bg-teal-ink", csv: "bg-teal-ink", py: "bg-accent-amber" };
const Folders = () => (
  <Visual label={`A project downloaded as one ZIP file, with a folder each for ${FOLDERS.map((f) => `${f.name} (${f.kinds.join(", ")})`).join(", ")}.`}>
    <ul className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-6">
      {FOLDERS.map((f) => (
        <li key={f.name} className="relative pt-7">
          <span className="absolute inset-x-2 bottom-3 top-2 rounded-t-[6px] bg-teal/35" /><span className="absolute left-0 top-4 h-6 w-2/5 rounded-t-[6px] bg-teal" />
          <span className="absolute inset-x-3 top-0 flex gap-1.5">{f.kinds.map((k) => <span key={k} className={`h-12 min-w-0 flex-1 rounded-t-[4px] pt-1 text-center font-mono text-[11px] font-medium text-white ${KIND[k]}`}>{k}</span>)}</span>
          <span className="relative flex h-14 items-end rounded-[6px] rounded-tl-none bg-teal px-2.5 pb-2 text-sm font-semibold text-navy shadow-card sm:h-16 sm:px-3">{f.name}</span>
        </li>
      ))}
    </ul>
  </Visual>
);

// --- The section -----------------------------------------------------------------------------------------------------------------------------

function Point({ title, line, className, dark = false, go, children }: { title: string; line: string; className: string; dark?: boolean; go?: { label: string; href: string }; children: ReactNode }) {
  return (
    <li className={`flex min-w-0 flex-col overflow-hidden rounded-frame p-5 sm:p-7 ${go ? LIFTS : ""} ${className}`}>
      <h3 className={`text-xl font-semibold leading-snug tracking-[-0.01em] sm:text-[1.375rem] ${dark ? "text-white" : "text-ink"}`}>{title}</h3>
      <p className={`mt-1.5 text-[15px] leading-snug ${dark ? "text-white/80" : "text-ink-soft"}`}>{line}</p>
      <div className="mt-6 flex flex-1 flex-col justify-center">{children}</div>
      {go && <CardLink href={go.href} className="mt-5 self-start">{go.label}</CardLink>}
    </li>
  );
}

const RULED = "bg-navy [background-image:linear-gradient(rgb(255_255_255/0.055)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.055)_1px,transparent_1px)] [background-size:32px_32px]";

/** The search in the picture, ready to run on the Literature page. */
export const SEARCH_LINK = `/literature?${new URLSearchParams({ source: "openalex", keywords: WHERE.keywords, country: "africa" })}`;

export function Different() {
  return (
    <ul className="grid gap-4 sm:gap-5 lg:grid-cols-12">
      <Point title="AI you can verify" line="Each value it reads comes with the sentence it was taken from." dark className={`lg:col-span-7 ${RULED}`}><Verified /></Point>
      <Point title="Search beyond the usual databases" line="Filter by where the authors work." go={{ label: "Run this search", href: SEARCH_LINK }} className="bg-accent-ocean/10 lg:col-span-5"><Authors /></Point>
      <Point title="References that are checked" line="As you find them and as you add them." go={{ label: "Format a citation free", href: "/citations" }} className="bg-accent-violet/10 lg:col-span-5"><References /></Point>
      <Point title="Your data and documents stay together" line="Download the whole project as one file." className="bg-teal/10 lg:col-span-7"><Folders /></Point>
    </ul>
  );
}
