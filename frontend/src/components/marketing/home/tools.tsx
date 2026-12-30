import { BarChart3, Check, ClipboardList, GraduationCap, ListChecks, Newspaper, Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconWrapper, type Tone } from "@/components/ds/icons";
import { GROUND, Visual } from "@/components/marketing/features/kit";
import { CHAPTERS, CHECKLIST, DATA, PROTOCOL, QUESTION } from "@/lib/features/demo/pictures";
import { FOUND, SAVED, SEARCH, TOTALS } from "@/lib/features/demo/search";
import { shortCitation } from "@/lib/literature/convert";
import { SOURCE_INFO, SOURCE_ORDER } from "@/lib/literature/types";
import { CardLink, LIFTS } from "./card-link";

// The six tools, each as one picture and one sentence. The pictures show one made-up study and one real search (lib/features/demo).

const PAPER = "font-[Times_New_Roman,Times,serif]";
const CARD = "min-w-0 border border-line bg-surface";

// --- Literature: what each database holds, flowing into one list ----------------------------------------------------------------------------

const DATABASES = SOURCE_ORDER.filter((s) => TOTALS[s]).map((s) => ({ name: SOURCE_INFO[s].name, papers: TOTALS[s]! }));
/** The largest database fills its box, and the others follow from it. */
const FLOW = (() => {
  const most = Math.max(...DATABASES.map((d) => d.papers)), widths = DATABASES.map((d) => 44 * Math.sqrt(d.papers / most)), all = widths.reduce((a, b) => a + b, 0);
  return widths.map((w, i) => ({ from: 22 + i * 52, to: 74 - all / 2 + widths.slice(0, i).reduce((a, b) => a + b, 0) + w / 2, w }));
})();
const LISTED = [SAVED, FOUND[2], FOUND[0]];

const Searched = () => (
  <Visual label={`One search for "${SEARCH.keywords}", made on ${SEARCH.on}: ${DATABASES.map((d) => `${d.papers.toLocaleString("en-GB")} papers in ${d.name}`).join(", ")}, in one list.`}>
    <p className={`flex h-10 items-center gap-2 rounded-control px-3 text-[13px] shadow-card ${CARD}`}><Search className="h-4 w-4 flex-none text-accent-ocean" />{SEARCH.keywords}</p>
    <div className="mt-3 grid grid-cols-[6.25rem_3rem_minmax(0,1fr)]">
      <div className="space-y-2">
        {DATABASES.map((d) => <p key={d.name} className={`flex h-11 flex-col justify-center rounded-control px-2.5 leading-tight shadow-card ${CARD}`}><span className="text-xs font-semibold">{d.name}</span><span className="mt-0.5 text-[13px] tabular-nums text-accent-ocean">{d.papers.toLocaleString("en-GB")}</span></p>)}
      </div>
      <svg viewBox="0 0 48 148" preserveAspectRatio="none" className="h-[9.25rem] w-full fill-accent-ocean/30">
        {FLOW.map((f) => <path key={f.from} d={`M0 ${f.from - f.w / 2}C24 ${f.from - f.w / 2} 24 ${f.to - f.w / 2} 48 ${f.to - f.w / 2}V${f.to + f.w / 2}C24 ${f.to + f.w / 2} 24 ${f.from + f.w / 2} 0 ${f.from + f.w / 2}Z`} />)}
      </svg>
      <div className={`h-60 rounded-control shadow-raised ${CARD}`}>
        {LISTED.map((w) => (
          <div key={w.id} className="border-b border-line px-3 py-2.5">
            <p className="line-clamp-2 text-xs font-medium leading-[1.35] text-primary">{w.title}</p>
            <p className="mt-1 truncate text-[11px] text-ink-muted">{shortCitation(w.authors, w.year)}</p>
          </div>
        ))}
      </div>
    </div>
  </Visual>
);

// --- Protocol: the document's pages behind the sections it was checked in --------------------------------------------------------------------

const Checked = () => (
  <Visual label={`The protocol "${PROTOCOL.title}": its title page, its conceptual framework, and ${PROTOCOL.sections.length} sections checked and consistent.`} className="relative h-full">
    <div className={`absolute left-0 top-2 h-72 w-[50%] -rotate-[4deg] rounded-[4px] px-3.5 pt-7 text-center shadow-raised ${CARD} ${PAPER}`}>
      <p className="text-balance text-sm font-bold leading-snug lg:max-xl:text-xs">{PROTOCOL.title}</p>
    </div>
    <div className={`absolute right-0 top-0 h-72 w-[52%] rotate-[3deg] rounded-[4px] px-3.5 pt-4 shadow-raised ${CARD}`}>
      <svg viewBox="0 0 150 104" className="w-full text-[10px]">
        {PROTOCOL.causes.map((c, i) => <g key={c}><rect x="1" y={1 + i * 36} width="56" height="28" rx="4" className="fill-accent-violet/10 stroke-accent-violet/50" /><text x="29" y={18.5 + i * 36} textAnchor="middle" className="fill-ink">{c}</text><path d={`M57 ${15 + i * 36}C74 ${15 + i * 36} 72 51 88 51`} className="fill-none stroke-accent-violet/60" strokeWidth="1.3" /></g>)}
        <rect x="89" y="35" width="60" height="32" rx="4" className="fill-accent-violet stroke-none" /><text x="119" y="54.5" textAnchor="middle" className="fill-white">{PROTOCOL.outcome}</text>
      </svg>
    </div>
    <div className={`absolute inset-x-[15%] top-[7.5rem] rounded-card shadow-raised ${CARD}`}>
      <p className="flex items-center justify-between border-b border-line px-3.5 py-2 text-[13px] font-semibold">Quality checks<span className="text-xs font-medium text-success-ink">{PROTOCOL.sections.length} of {PROTOCOL.sections.length}</span></p>
      <ul className="space-y-1.5 px-3.5 py-2">{PROTOCOL.sections.slice(1, 7).map((s) => <li key={s} className="flex items-center justify-between text-[13px]">{s}<span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-success-bg text-success-ink"><Check className="h-3 w-3" strokeWidth={3} /></span></li>)}</ul>
    </div>
  </Visual>
);

// --- Questionnaire: a question on a phone, and the column its answers fill ------------------------------------------------------------------

const Asked = () => (
  <Visual label={`Question ${QUESTION.n} of the ${QUESTION.survey} on a phone, "${QUESTION.text}", answered ${QUESTION.answers[0]}. The answer fills the first row of its column in the dataset.`} className="flex h-full justify-center gap-5 lg:max-xl:gap-3">
    <div className="h-72 w-[10.5rem] flex-none rounded-[1.6rem] border-[5px] border-navy bg-surface px-3 pt-3.5 shadow-raised">
      <span className="block h-1.5 overflow-hidden rounded-full bg-gold/20"><span className="block h-full w-3/5 rounded-full bg-gold" /></span>
      <p className="mt-3 text-[13px] font-semibold leading-snug">{QUESTION.text}</p>
      <ul className="mt-2.5 space-y-1.5">
        {QUESTION.options.map((o, i) => <li key={o} className={`flex h-9 items-center gap-2 rounded-control border px-2.5 text-[13px] ${i ? "border-line-strong" : "border-accent-amber bg-gold/15 font-medium"}`}><span className={`h-3.5 w-3.5 flex-none rounded-full border ${i ? "border-line-strong" : "border-4 border-accent-amber"}`} />{o}</li>)}
      </ul>
    </div>
    <div className={`mt-6 h-72 min-w-0 flex-1 rounded-t-card text-[13px] shadow-raised ${CARD}`}>
      <p className="truncate border-b border-line bg-canvas px-3 py-2 text-xs font-semibold">{QUESTION.text}</p>
      {QUESTION.answers.map((a, i) => <p key={i} className={`flex h-[1.9rem] items-center gap-3 border-b border-line px-3 tabular-nums ${i ? "" : "bg-gold/15 font-semibold"}`}><span className="w-3 text-right text-xs font-normal text-ink-muted">{i + 1}</span>{a}</p>)}
    </div>
  </Visual>
);

// --- Data Studio: the data behind the model made from them ----------------------------------------------------------------------------------

const Analysed = () => {
  const x = (v: number) => 4 + v * 172, y = (v: number) => 100 - v * 96, line = DATA.roc.points.map(([a, b], i) => `${i ? "L" : "M"}${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join("");
  return (
    <Visual label={`The first rows of ${DATA.rows} in the study's data, and the ROC curve of the regression made from them, with an area under the curve of ${DATA.roc.auc}.`} className="relative h-full">
      <div className={`h-72 overflow-hidden rounded-card shadow-card ${CARD}`}>
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="bg-canvas"><tr>{DATA.columns.map((c) => <th key={c} className="whitespace-nowrap border-b border-r border-line px-2.5 py-2 font-semibold">{c}</th>)}</tr></thead>
          <tbody>{DATA.first.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className="border-b border-r border-line px-2.5 py-[7px]">{String(c).replace("-", "\u2212")}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className={`absolute bottom-3.5 right-3 w-[13.25rem] rounded-card p-3 shadow-raised ${CARD}`}>
        <p className="flex items-center justify-between text-[13px] font-semibold">ROC curve<span className="rounded-full bg-teal/15 px-2 py-0.5 text-xs text-teal-ink">AUC {DATA.roc.auc}</span></p>
        <svg viewBox="0 0 180 104" className="mt-2.5 w-full">
          <path d={`${line}L${x(1)} ${y(0)}L${x(0)} ${y(0)}Z`} className="fill-teal/15" />
          <path d={`M${x(0)} ${y(1)}V${y(0)}H${x(1)}`} className="fill-none stroke-line-strong" />
          <path d={`M${x(0)} ${y(0)}L${x(1)} ${y(1)}`} className="fill-none stroke-ink-muted" strokeDasharray="3 3" />
          <path d={line} className="fill-none stroke-teal-ink" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
      </div>
    </Visual>
  );
};

// --- Dissertation: two chapters, and what fills them ----------------------------------------------------------------------------------------

const Lines = ({ of, className }: { of: number[]; className: string }) => <div className="space-y-[7px]">{of.map((w, i) => <span key={i} className={`block h-[5px] rounded-full ${className}`} style={{ width: `${w}%` }} />)}</div>;
const Source = ({ icon: Icon, className, children }: { icon: LucideIcon; className: string; children: ReactNode }) => <p className={`absolute z-10 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-white shadow-raised ${className}`}><Icon className="h-3.5 w-3.5" />{children}</p>;

const Written = () => (
  <Visual label={`Two pages of the dissertation. ${CHAPTERS.protocol} is filled from the protocol, and ${CHAPTERS.results} from the results.`} className="relative h-full">
    <Source icon={ClipboardList} className="left-0 top-1 bg-accent-violet">Your protocol</Source>
    <Source icon={BarChart3} className="right-0 top-1 bg-teal-ink">Your results</Source>
    <div className={`absolute left-1 top-9 h-72 w-[48%] -rotate-[3deg] rounded-[4px] px-4 pt-5 shadow-raised ${CARD}`}>
      <p className={`mb-3 text-[13px] font-bold leading-snug ${PAPER}`}>{CHAPTERS.protocol}</p>
      <Lines of={[96, 100, 88, 94, 60]} className="bg-accent-violet/35" /><div className="h-3.5" /><Lines of={[92, 100, 97, 45]} className="bg-accent-violet/35" /><div className="h-3.5" /><Lines of={[100, 90, 96]} className="bg-line" />
    </div>
    <div className={`absolute right-1 top-9 h-72 w-[48%] rotate-[2deg] rounded-[4px] px-4 pt-5 shadow-raised ${CARD}`}>
      <p className={`mb-3 text-[13px] font-bold leading-snug ${PAPER}`}>{CHAPTERS.results}</p>
      <Lines of={[100, 72]} className="bg-line" />
      <div className="mt-3 flex h-16 items-end justify-center gap-3 border-b border-ink-muted/60 px-4"><span className="h-full w-8 bg-teal/70" /><span className="h-[32%] w-8 bg-teal/70" /></div>
      <div className="mt-3.5 grid grid-cols-3 border-l border-t border-line-strong">{Array.from({ length: 9 }, (_, i) => <span key={i} className={`flex h-5 items-center border-b border-r border-line-strong px-1.5 ${i < 3 ? "bg-teal/15" : ""}`}><span className={`h-1 rounded-full ${i < 3 ? "bg-teal-ink/60" : "bg-teal/50"}`} style={{ width: `${[70, 60, 50][i % 3]}%` }} /></span>)}</div>
    </div>
  </Visual>
);

// --- Manuscript: the reporting checklist, item by item --------------------------------------------------------------------------------------

const Reported = () => {
  const { items, open, notApplicable, name } = CHECKLIST, done = items - open.length - notApplicable.length;
  return (
    <Visual label={`The ${name} checklist of the article: ${done} of its ${items} items are reported.`} className={`h-72 rounded-card p-4 shadow-raised ${CARD}`}>
      <p className="flex items-baseline justify-between text-[13px] font-semibold">{name}<span className="font-normal text-ink-soft"><b className="font-semibold text-ink">{done}</b> reported</span></p>
      <ul className="mt-3 grid grid-cols-6 gap-1.5 max-sm:gap-1">
        {Array.from({ length: items }, (_, i) => i + 1).map((n) => <li key={n} className={`flex h-8 items-center justify-center rounded-[6px] text-[13px] font-medium max-sm:h-7 tabular-nums ${open.includes(n) || notApplicable.includes(n) ? "border border-dashed border-line-strong text-ink-muted" : "bg-primary text-white"}`}>{n}</li>)}
      </ul>
    </Visual>
  );
};

// --- The section -----------------------------------------------------------------------------------------------------------------------------

type Tool = { name: string; tone: Tone; icon: LucideIcon; line: string; go: string; href: string; drawing: ReactNode };
const TOOLS: Tool[] = [
  { name: "Literature Explorer", tone: "ocean", icon: Search, line: "Five databases in one search.", go: "Search now", href: "/literature", drawing: <Searched /> },
  { name: "Protocol Builder", tone: "violet", icon: ClipboardList, line: "Points out the gaps as you write.", go: "See a protocol", href: "/features/protocol-builder", drawing: <Checked /> },
  { name: "Questionnaire Builder", tone: "gold", icon: ListChecks, line: "Answers that become a dataset.", go: "Write your questions", href: "/tools/questionnaire-builder", drawing: <Asked /> },
  { name: "Data Studio", tone: "teal", icon: BarChart3, line: "From raw data to a tested result.", go: "See an analysis", href: "/features/data-studio", drawing: <Analysed /> },
  { name: "Dissertation Builder", tone: "terracotta", icon: GraduationCap, line: "Starts from your protocol and results.", go: "See a dissertation", href: "/features/dissertation-builder", drawing: <Written /> },
  { name: "Manuscript Builder", tone: "cobalt", icon: Newspaper, line: "A journal article, checked item by item.", go: "See an article", href: "/features/manuscript-builder", drawing: <Reported /> },
];

/** The cards in a grid; on a phone, in a row to swipe through, with the edge of the next one showing. */
export function Tools() {
  return (
    <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 [scrollbar-width:thin] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:p-0 lg:grid-cols-3">
      {TOOLS.map((t) => (
        <li key={t.name} className={`flex w-[19.5rem] max-w-[86%] flex-none snap-start flex-col overflow-hidden rounded-frame sm:w-auto sm:max-w-none ${LIFTS} ${GROUND[t.tone]}`}>
          <div className="p-4 pb-0 sm:p-5 sm:pb-0">
            <h3 className="flex items-center gap-3 text-lg font-semibold tracking-[-0.01em] text-ink"><IconWrapper icon={t.icon} tone={t.tone} className="!bg-surface" />{t.name}</h3>
            <p className="mt-2.5 text-[15px] leading-snug text-ink-soft sm:mt-3">{t.line}</p>
            <CardLink href={t.href} className="mt-1.5">{t.go}</CardLink>
          </div>
          <div className="mt-auto h-56 overflow-hidden px-4 pt-4 sm:h-[14.5rem] sm:px-5 sm:pt-5"><div className="h-full transition-transform duration-500 motion-safe:group-hover:-translate-y-1.5">{t.drawing}</div></div>
        </li>
      ))}
    </ul>
  );
}
