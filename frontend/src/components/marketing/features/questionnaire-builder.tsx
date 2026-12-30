import { CalendarDays, Clock, Info, MapPin, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Chart } from "@/components/datastudio/chart";
import { QTYPES, isNumeric, rangeText, type QType } from "@/lib/builders/questionnaire";
import { SURVEY_TITLE, column, demoChecks, demoFiles, demoHistogram, demoResponses, demoSurvey, question } from "@/lib/features/demo/survey";
import { nRows } from "@/lib/datastudio/types";
import type { ToolInStudy } from "@/lib/tools/seo";
import { Panel, PanelGrid, Sheet, Stage, Visual } from "./kit";
import { Switcher } from "./switcher";

// The Questionnaire Builder page's visuals: the five questions the builder opens with, as a printed form, as files, on a phone, as a
// dataset and as a chart.

const TONE = "gold";

// --- Beside the builder: what Build makes ------------------------------------------------------------------------------------------------

/** The printed form, in the order and words of the Word file (lib/builders/questionnaire-docx.ts), down to question `last`. */
function PrintedForm({ last }: { last: number }) {
  const { questions, jumps } = demoSurvey(), shown = questions.filter((q) => q.n <= last), line = "text-ink-muted";
  const blanks = [["Interviewer ID:", "______"], ["Date of interview:", "__/__/__"], ["Respondent ID:", "______"], ["Time started:", "__ : __"]];
  return (
    <div className="rounded-t-[3px] bg-surface px-5 pb-8 pt-6 text-[13px] leading-snug shadow-raised sm:px-7" style={{ fontFamily: 'Calibri, Carlito, "Segoe UI", sans-serif' }}>
      <p className="text-lg font-bold">{SURVEY_TITLE}</p>
      <div className="mt-3 grid grid-cols-2 border-l border-t border-ink/50">{blanks.map(([k, v]) => <p key={k} className="whitespace-nowrap border-b border-r border-ink/50 px-2 py-1.5 text-xs"><b>{k}</b> <span className={line}>{v}</span></p>)}</div>
      <p className="mt-2.5 text-xs italic text-ink-muted">Answer codes are in brackets. Follow the “Go to” instructions.</p>
      {shown.map((q, i) => (
        <div key={q.id}>
          {q.section !== shown[i - 1]?.section && <p className="mt-4 text-[15px] font-bold uppercase">{q.section}</p>}
          <p className="mt-2.5 font-bold">{q.n}. {q.text}</p>
          {q.showIf && <p className="pl-4 text-xs italic text-ink-muted">Ask only if Q{q.showIf.n} is &quot;{q.showIf.value}&quot;.</p>}
          {q.choices.map(([code, label]) => {
            const to = jumps.get(q.id)?.get(code);
            return <p key={code} className="mt-0.5 flex items-center gap-1.5 pl-4"><span className="h-3 w-3 flex-none border border-ink/70" />{label} <span className="text-xs text-ink-muted">({code})</span>{to && <b className="pl-1.5 text-xs">→ Go to {to}</b>}</p>;
          })}
          {isNumeric(q.type) && <p className="mt-0.5 pl-4"><span className={line}>__________</span> {q.unit} <span className="text-ink-soft">({rangeText(q)})</span></p>}
        </div>
      ))}
    </div>
  );
}

const MADE = [["docx", "Printable form"], ["xlsx", "XLSForm"], ["csv", "REDCap dictionary"], ["csv", "Codebook"]] as const;
const Ext = ({ children }: { children: string }) => <span className={`w-11 flex-none rounded px-1 py-0.5 text-center font-mono text-xs font-medium ${children === "docx" ? "bg-primary/10 text-primary" : "bg-teal/10 text-teal-ink"}`}>{children}</span>;

export function WhatBuildMakes() {
  const { questions } = demoSurvey();
  return (
    <aside aria-labelledby="makes-title" className="min-w-0 print:hidden">
      <Visual label={`The printable form for the sample survey, "${SURVEY_TITLE}": ${questions.slice(0, 4).map((q) => `${q.n}, ${q.text}`).join(" ")} Build also makes an XLSForm, a REDCap dictionary and a codebook.`} className="relative -mx-4 h-[33rem] overflow-hidden bg-gold/15 px-4 pt-6 sm:mx-0 sm:rounded-frame sm:px-7 sm:pt-7 lg:h-[39.5rem]">
        <PrintedForm last={4} />
        <div className="absolute inset-x-0 bottom-0 grid grid-cols-2 gap-2 border-t border-line bg-surface p-4 sm:px-7">
          {MADE.map(([ext, name]) => <p key={name} className="flex items-center gap-2 text-[13px] font-medium"><Ext>{ext}</Ext>{name}</p>)}
        </div>
      </Visual>
      <h2 id="makes-title" className="mt-5 text-xl font-semibold leading-snug tracking-[-0.01em] text-ink">What Build makes</h2>
      <p className="type-body mt-1.5">Four files from the same questions, shown here for the sample survey.</p>
    </aside>
  );
}

// --- What the builder does ---------------------------------------------------------------------------------------------------------------

const Dot = ({ on = false, square = false }: { on?: boolean; square?: boolean }) => (
  <span className={`flex h-4 w-4 flex-none items-center justify-center border ${square ? "rounded-[4px]" : "rounded-full"} ${on ? "border-primary bg-primary" : "border-line-strong bg-surface"}`}>{on && <span className={`h-1.5 w-1.5 bg-surface ${square ? "rounded-[1px]" : "rounded-full"}`} />}</span>
);
const Choice = ({ on, square, children }: { on?: boolean; square?: boolean; children: ReactNode }) => <span className="flex items-center gap-2 text-[13px] leading-none"><Dot on={on} square={square} />{children}</span>;
const Input = ({ children, icon }: { children: ReactNode; icon?: ReactNode }) => <span className="flex h-9 w-full items-center justify-between gap-2 rounded-control border border-line-strong bg-surface px-2.5 text-[13px]">{children}{icon}</span>;

/** How a person answers each type, in the order the builder lists them. */
const ANSWERS: Record<QType, ReactNode> = {
  single: <><Choice on>Urban</Choice><Choice>Rural</Choice></>,
  multi: <><Choice square on>Fever</Choice><Choice square on>Cough</Choice></>,
  yesno: <span className="grid w-full grid-cols-2 gap-1.5 text-center text-[13px] font-medium leading-8"><span className="rounded-control border border-primary bg-surface-soft">Yes</span><span className="rounded-control border border-line">No</span></span>,
  integer: <Input>34<span className="text-ink-muted">years</span></Input>,
  number: <Input>61.5<span className="text-ink-muted">kg</span></Input>,
  scale: <span className="w-full"><span className="relative flex justify-between before:absolute before:inset-x-2 before:top-1/2 before:h-px before:bg-line-strong">{[1, 2, 3, 4, 5].map((n) => <span key={n} className="relative"><Dot on={n === 4} /></span>)}</span><span className="mt-2 flex justify-between text-xs text-ink-muted"><span>Strongly disagree</span><span>Strongly agree</span></span></span>,
  date: <Input icon={<CalendarDays className="h-4 w-4 text-ink-muted" />}>14/03/2026</Input>,
  time: <Input icon={<Clock className="h-4 w-4 text-ink-muted" />}>08:30</Input>,
  text: <span className="flex h-9 w-full flex-col justify-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5"><span className="h-1 w-4/5 rounded-full bg-line-strong" /><span className="h-1 w-1/2 rounded-full bg-line-strong" /></span>,
  gps: <Input icon={<MapPin className="h-4 w-4 text-primary" />}>0.348, 32.583</Input>,
  note: <span className="flex h-9 w-full items-center gap-2 rounded-control bg-surface-soft px-2.5 text-[13px]"><Info className="h-4 w-4 flex-none text-primary" />Read aloud</span>,
};

function AnswerTypes() {
  return (
    <Visual className="grid grid-flow-dense grid-cols-2 gap-2.5 sm:grid-cols-3" label={`The answer types: ${QTYPES.map((t) => t.label.toLowerCase()).join(", ")}.`}>
      {QTYPES.map((t) => (
        <div key={t.value} className={`flex min-w-0 flex-col rounded-card border border-line bg-surface p-3.5 shadow-card ${t.value === "scale" ? "col-span-2" : ""}`}>
          <p className="text-xs font-medium text-ink-muted">{t.label.replace(" (no answer)", "")}</p>
          <div className="mt-2.5 flex grow flex-col justify-center gap-2">{ANSWERS[t.value]}</div>
        </div>
      ))}
    </Visual>
  );
}

function SkipLogic() {
  const { jumps } = demoSurvey(), from = question(3), next = question(4), to = jumps.get(from.id)!;
  return (
    <Visual label={`Question 3, "${from.text}". ${from.choices.map(([code, l]) => (to.has(code) ? `${l} goes to ${to.get(code)}` : `${l} asks question 4, "${next.text}"`)).join(". ")}.`}>
      <Sheet className="p-4">
        <p className="text-[15px] font-medium leading-snug"><span className="text-ink-muted">3. </span>{from.text}</p>
      </Sheet>
      <div className="ml-6">
        {from.choices.map(([code, l], i) => {
          const skips = to.has(code), last = i === from.choices.length - 1;
          return (
            <div key={code} className="relative flex items-center pl-5 pt-4">
              <span className={`absolute left-0 top-0 border-l-2 border-line-strong ${last ? "h-[calc(50%+0.5rem)]" : "h-full"}`} />
              <span className="absolute left-0 top-[calc(50%+0.5rem)] w-5 border-t-2 border-line-strong" />
              <span className={`w-[6.25rem] flex-none rounded-full border py-2 text-center text-[13px] font-medium leading-none ${skips ? "border-line-strong bg-surface text-ink-soft" : "border-primary bg-primary text-white"}`}>{l}</span>
              <span className={`w-6 flex-none border-t-2 sm:w-9 ${skips ? "border-dashed border-line-strong" : "border-primary"}`} />
              {skips ? <span className="rounded-full border-2 border-dashed border-line-strong px-3.5 py-2 text-[13px] font-semibold leading-none text-ink-soft">Go to {to.get(code)}</span> : (
                <Sheet className="grow !border-primary p-3.5">
                  <p className="text-[15px] font-medium leading-snug"><span className="text-ink-muted">4. </span>{next.text}</p>
                  <div className="mt-2.5"><Input>3<span className="text-ink-muted">{next.unit}</span></Input></div>
                  <p className="mt-2 text-xs text-ink-muted">{rangeText(next)} {next.unit} allowed</p>
                </Sheet>
              )}
            </div>
          );
        })}
      </div>
    </Visual>
  );
}

function Checks() {
  const checks = demoChecks();
  return (
    <Visual className="space-y-2.5" label={`What the wording checks say: ${checks.map((c) => `"${c.text}" ${c.says}`).join(" ")}`}>
      {checks.map((c, i) => {
        const at = c.text.indexOf(c.words);
        return (
          <Sheet key={c.text} className="px-4 py-3">
            <p className="text-[15px] font-medium leading-snug">{c.text.slice(0, at)}<mark className="rounded-sm bg-warning-bg px-0.5 text-warning-ink underline decoration-warning-line decoration-2 underline-offset-4">{c.words}</mark>{c.text.slice(at + c.words.length)}</p>
            <p className="mt-1.5 flex gap-1.5 text-[13px] leading-snug text-warning-ink"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-none" strokeWidth={2.25} />Question {i + 1} {c.says}</p>
          </Sheet>
        );
      })}
    </Visual>
  );
}

/** A file's sheet as rows, with the skip logic marked. */
function FileSheet({ name, rows, widths }: { name: string; rows: string[][]; widths: string }) {
  const logic = (c: string) => /^\$\{|^\[/.test(c);
  return (
    <Visual label={`${name}: ${rows.slice(1).map((r) => r.filter(Boolean).join(", ")).join("; ")}.`}>
      <Sheet>
        <div className={`grid min-w-0 text-[13px] ${widths}`}>
          {rows.slice(0, 9).flatMap((r, i) => r.map((c, j) => (
            <span key={`${i}-${j}`} className={`truncate border-b border-line px-3 py-3 leading-5 ${j === 0 && i ? "font-mono text-xs leading-5" : ""} ${i === 0 ? "bg-canvas text-xs font-semibold leading-5 text-ink-muted" : ""} ${logic(c) ? "bg-primary/10 font-mono text-xs leading-5 text-primary" : ""}`}>{c || "\u00a0"}</span>
          )))}
        </div>
      </Sheet>
    </Visual>
  );
}

function Files() {
  const f = demoFiles(), of = (rows: string[][], columns: number[], head: string[]) => [head, ...rows.slice(1).filter((r) => !/_group$/.test(r[0])).map((r) => columns.map((c) => r[c]))];
  return (
    <Switcher
      label="File"
      panes={[
        { id: "xlsform", label: "XLSForm", pane: <FileSheet name="The XLSForm" rows={of(f.xlsform, [0, 2, 3], ["type", "label", "relevant"])} widths="grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1.2fr)]" /> },
        { id: "redcap", label: "REDCap dictionary", pane: <FileSheet name="The REDCap data dictionary" rows={of(f.redcap.filter((r) => r[0] !== "record_id"), [0, 1, 4], ["Field name", "Field type", "Branching logic"])} widths="grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)_minmax(0,1.2fr)]" /> },
        { id: "codebook", label: "Codebook", pane: <FileSheet name="The codebook" rows={of(f.codebook, [0, 3, 4], ["variable", "values", "range"])} widths="grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,0.6fr)]" /> },
      ]}
    />
  );
}

export function BuilderPanels({ does }: { does: ToolInStudy["does"] }) {
  const point = (id: string) => does.find((d) => d.id === id)!;
  return (
    <PanelGrid>
      <Panel point={point("types")} tone={TONE} span={7}><AnswerTypes /></Panel>
      <Panel point={point("skip")} tone={TONE} span={5}><SkipLogic /></Panel>
      <Panel point={point("checks")} tone={TONE} span={5}><Checks /></Panel>
      <Panel point={point("files")} tone={TONE} span={7} top><Files /></Panel>
    </PanelGrid>
  );
}

// --- After the questions: phone, dataset and chart ---------------------------------------------------------------------------------------

function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[14rem] rounded-[1.75rem] border border-white/20 bg-[color-mix(in_oklab,var(--color-navy)_55%,black)] p-1.5 shadow-raised">
      <div className="h-[24rem] overflow-hidden rounded-[1.4rem] bg-canvas px-2.5 text-ink sm:px-3">
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong" />
        <p className="mt-3 truncate text-[13px] font-semibold">{SURVEY_TITLE}</p>
        {children}
      </div>
    </div>
  );
}

function PhoneQuestion() {
  const q = question(3);
  return (
    <Phone>
      <div className="mt-3 rounded-card border border-line bg-surface">
        <div className="p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{q.section}</p>
          <p className="mt-1.5 text-[15px] font-medium leading-snug"><span className="text-ink-muted">{q.n}. </span>{q.text}</p>
          <div className="mt-3 space-y-1.5">{q.options.map((o, i) => <p key={o} className={`flex min-h-10 items-center gap-2 rounded-control border px-2.5 text-sm leading-tight ${i === 0 ? "border-primary bg-surface-soft" : "border-line"}`}><Dot on={i === 0} />{o}</p>)}</div>
        </div>
        <div className="flex justify-between border-t border-line p-2.5 text-[13px] font-medium"><span className="rounded-control border border-line-strong px-3 py-1.5">Back</span><span className="rounded-control bg-primary px-3.5 py-1.5 text-white">Next</span></div>
      </div>
    </Phone>
  );
}
const ON_PHONE = () => { const q = question(3); return `The web form on a phone, showing question 3, "${q.text}", with the answers ${q.options.join(", ")}. ${q.options[0]} is chosen.`; };

const WebForm = () => <Visual label={ON_PHONE()}><PhoneQuestion /></Visual>;

/** For the main Features page: the same survey on paper and on a phone. */
export function SurveyGlance() {
  return (
    <Visual className="relative -mb-4 h-[32rem] overflow-hidden sm:-mb-7" label={`The printed form for a sample survey, "${SURVEY_TITLE}". ${ON_PHONE()}`}>
      <PrintedForm last={4} />
      <div className="absolute -right-1 top-32 w-[12.75rem]"><PhoneQuestion /></div>
    </Visual>
  );
}

function Consent() {
  const paragraphs = demoSurvey().consent.split("\n\n");
  return (
    <Visual label={`The first screen behind the public link: ${paragraphs.join(" ")} Two buttons: I agree to take part, and No, thank you.`}>
      <Phone>
        <div className="mt-3 rounded-card border border-line bg-surface p-3">
          <p className="text-sm font-semibold">Before you start</p>
          <div className="relative mt-1.5 max-h-[10.5rem] space-y-1.5 overflow-hidden text-xs leading-[1.45] text-ink-soft [mask-image:linear-gradient(black_85%,transparent)]">{paragraphs.map((p) => <p key={p}>{p}</p>)}</div>
          <p className="mt-3 rounded-control bg-primary px-2 py-2 text-center text-[13px] font-medium text-white">I agree to take part</p>
          <p className="mt-1.5 rounded-control border border-line-strong px-2 py-2 text-center text-[13px] font-medium">No, thank you</p>
        </div>
      </Phone>
    </Visual>
  );
}

function Responses() {
  const had = question(3), days = question(4), a = column(had.variable), b = column(days.variable), rows = a.cells.slice(0, 10).map((x, i) => [String(i + 1), x, b.cells[i]]);
  return (
    <Visual label={`The responses as a dataset of ${nRows(demoResponses())} rows. Each column carries its question, "${a.label}" and "${b.label}", and answers read ${had.options.join(", ")} rather than a code.`}>
      <Sheet title="Responses" note={`${nRows(demoResponses())} rows`} className="!border-white/20">
        <div className="grid h-[21.4rem] grid-cols-[2.5rem_minmax(0,1.35fr)_minmax(0,1fr)] content-start overflow-hidden text-[13px]">
          {["#", a.label, b.label].map((h, j) => <span key={h} className={`border-b border-line-strong px-2.5 py-2.5 text-xs font-semibold leading-snug ${j ? "bg-teal/10 text-teal-ink" : "bg-canvas text-ink-muted"}`}>{h}</span>)}
          {rows.flatMap((r) => r.map((c, j) => <span key={`${r[0]}-${j}`} className={`border-b border-line px-2.5 py-1.5 leading-5 ${j === 0 ? "bg-canvas text-ink-muted" : ""} ${j === 2 ? "tabular-nums" : ""}`}>{c || "\u00a0"}</span>))}
        </div>
      </Sheet>
    </Visual>
  );
}

function ResponseChart() {
  const q = question(4);
  return (
    <Visual label={`Data Studio's chart of the answers to "${q.text}", in ${q.unit}.`}>
      <Sheet title={q.text} note={q.unit} className="!border-white/20">
        <div className="flex h-[21.4rem] items-center justify-center px-1 [&>svg]:h-auto [&>svg]:max-w-full"><Chart untitled chart={demoHistogram(q.variable, 7)} style={{ fontFamily: "inherit", palette: "toprot", width: 290, height: 320, fontSize: 13, showLegend: false, xLabel: "Days", yLabel: "People" }} /></div>
      </Sheet>
    </Visual>
  );
}

const SHOWS = [WebForm, Consent, Responses, ResponseChart];

/** What happens to the questions next, in four pictures with their steps under them. */
export function AfterTheQuestions({ steps }: { steps: { title: string; text: string; link?: ReactNode }[] }) {
  return (
    <Stage>
      <ol className="grid grid-cols-2 gap-x-3 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.5fr)] lg:gap-x-6">
        {steps.map((s, i) => {
          const Show = SHOWS[i];
          return (
            <li key={s.title} className={i > 1 ? "col-span-2 lg:col-span-1" : ""}>
              <Show />
              <div className="mt-5 text-white">
                <h3 className="flex items-start gap-2.5 text-base font-semibold leading-6"><span aria-hidden="true" className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-white text-xs font-semibold text-navy">{i + 1}</span>{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/75">{s.text}</p>
                {s.link}
              </div>
            </li>
          );
        })}
      </ol>
    </Stage>
  );
}
