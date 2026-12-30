import { ArrowDown, Check, FileText, Library, Table2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { designHint } from "@/lib/evidence/model";
import { CITED, IDENTIFIED, IN_OPENALEX, IN_PUBMED, LOG, PAPER, SENTENCE } from "@/lib/features/demo/paper";
import { SEARCH } from "@/lib/features/demo/search";
import type { FeaturePoint } from "@/lib/features/pages";
import { shortCitation } from "@/lib/literature/convert";
import { typeLabels } from "@/lib/literature/explorer-state";
import { SOURCE_INFO, type Work } from "@/lib/literature/types";
import { References } from "./doc";
import { Panel, PanelGrid, Paper, Sheet, Tag, Visual } from "./kit";
import { Switcher } from "./switcher";

// The Literature page's visuals: one paper from a real search, found twice and shown once, saved to a project, cited in three styles, and
// the search itself in a review's log.

const TONE = "ocean", LINE = "border-accent-ocean/40";
const byline = `${shortCitation(PAPER.authors, PAPER.year)} · ${PAPER.journal}`;
/** A citation as plain text: the styles write italics and the ampersand as HTML. */
const asText = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#38;|&amp;/g, "&");
const number = (n: number) => n.toLocaleString("en-GB");

const Ticked = () => <span className="mt-0.5 flex h-[1.125rem] w-[1.125rem] flex-none items-center justify-center rounded-[4px] bg-primary text-white"><Check className="h-3 w-3" strokeWidth={3.5} /></span>;

// --- Two copies become one result ---------------------------------------------------------------------------------------------------------

/** What each database adds to the record, in its own colour, so that it can be found again in the merged one. */
const COPIES = [
  { work: IN_PUBMED, knows: typeLabels(IN_PUBMED).slice(1), look: "bg-primary/10 text-primary" },
  { work: IN_OPENALEX, knows: [`Cited by ${IN_OPENALEX.citedBy}`, `${IN_OPENALEX.referencesCount} references`], look: "bg-accent-violet/10 text-accent-violet" },
];
const Known = ({ look, children }: { look: string; children: ReactNode }) => <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold leading-4 ${look}`}>{children}</span>;
const nameOf = (w: Work) => SOURCE_INFO[w.source].name;

function OneResult() {
  return (
    <Visual label={`One paper, "${PAPER.title}", found in two databases. ${COPIES.map((c) => `${nameOf(c.work)} adds: ${c.knows.join(", ")}`).join(". ")}. The search shows it once, with all of this.`}>
      <div className="grid grid-cols-2 gap-x-3 sm:gap-x-6">
        {COPIES.map(({ work, knows, look }, i) => (
          <div key={work.id} className="flex min-w-0 flex-col">
            <Sheet title={nameOf(work)} className="grow">
              <div className="px-4 pb-4 pt-3">
                <p className="line-clamp-2 text-[13px] leading-snug text-ink-soft">{work.title}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">{knows.map((k) => <Known key={k} look={look}>{k}</Known>)}</div>
              </div>
            </Sheet>
            {/* Each half of the join ends in the middle of the gap between the two records. */}
            <span className={`h-6 w-[calc(50%+0.375rem)] border-b-2 sm:w-[calc(50%+0.75rem)] ${LINE} ${i ? "-ml-1.5 self-start rounded-br-lg border-r-2 sm:-ml-3" : "-mr-1.5 self-end rounded-bl-lg border-l-2 sm:-mr-3"}`} />
          </div>
        ))}
      </div>
      <span className={`mx-auto block h-5 w-0 border-l-2 ${LINE}`} />
      <Sheet className="!border-primary/40 p-4 sm:p-5">
        <div className="flex gap-3">
          <Ticked />
          <div className="min-w-0">
            <p className="text-balance text-base font-semibold leading-snug">{PAPER.title}</p>
            <p className="mt-1 text-[13px] text-ink-soft">{byline}</p>
            <p className="mt-2.5 text-[13px] text-ink-muted">Found in {PAPER.foundIn!.map((s) => SOURCE_INFO[s].name).join(", ")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">{COPIES.flatMap((c) => c.knows.map((k) => <Known key={k} look={c.look}>{k}</Known>))}</div>
          </div>
        </div>
      </Sheet>
    </Visual>
  );
}

// --- Saved to a project -------------------------------------------------------------------------------------------------------------------

const Done = ({ children }: { children: string }) => <Tag tone="good"><Check className="h-3 w-3" strokeWidth={3} />{children}</Tag>;
const PLACES: { icon: LucideIcon; name: string; tag: string; text: string }[] = [
  { icon: Library, name: "References", tag: "In project", text: shortCitation(PAPER.authors, PAPER.year) },
  { icon: Table2, name: "Evidence table", tag: "Row added", text: `Study design: ${designHint(PAPER.publicationTypes)}` },
  { icon: FileText, name: "PDF library", tag: "Free copy", text: "Highlight it and search inside" },
];

function SavedPaper() {
  return (
    <Visual label={`The paper is saved to a project once and goes to three places: ${PLACES.map((p) => `${p.name}, ${p.text}`).join("; ")}.`}>
      <Sheet className="flex items-center gap-3 px-4 py-3">
        <Ticked />
        <p className="min-w-0 grow text-[15px] font-medium leading-snug">1 selected</p>
        <span className="flex-none rounded-control bg-primary px-3.5 py-2 text-[13px] font-medium text-white">Save to project</span>
      </Sheet>
      <div className="ml-6">
        {PLACES.map(({ icon: Icon, name, tag, text }, i) => (
          <div key={name} className="relative pl-6 pt-4">
            <span className={`absolute left-0 top-0 border-l-2 ${LINE} ${i === PLACES.length - 1 ? "h-[calc(50%+0.5rem)]" : "h-full"}`} />
            <span className={`absolute left-0 top-[calc(50%+0.5rem)] w-6 border-t-2 ${LINE}`} />
            <Sheet className="flex items-center gap-3.5 p-4">
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-control bg-accent-ocean/10 text-accent-ocean"><Icon className="h-5 w-5" strokeWidth={1.9} /></span>
              <div className="min-w-0 grow">
                <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[15px] font-semibold">{name}<Done>{tag}</Done></p>
                <p className="mt-0.5 text-[13px] leading-snug text-ink-soft">{text}</p>
              </div>
            </Sheet>
          </div>
        ))}
      </div>
    </Visual>
  );
}

// --- Cited in a document ------------------------------------------------------------------------------------------------------------------

function CitedPaper() {
  return (
    <Switcher
      label="Citation style"
      panes={CITED.map((c) => ({
        id: c.id, label: c.name,
        pane: (
          <Visual label={`A background section in ${c.name} style: "${SENTENCE} ${asText(c.label)}." The reference list below it: ${asText(c.reference)}`}>
            <Paper className="min-h-[19rem] px-6 py-6 sm:px-8 sm:py-7">
              <p className="text-lg font-bold">Background</p>
              <p className="mt-1.5">{SENTENCE} <span className="rounded-sm bg-primary/10 px-0.5 text-primary" dangerouslySetInnerHTML={{ __html: c.label }} />.</p>
              <p className="mt-6 text-lg font-bold">References</p>
              <References entries={[c.reference]} />
            </Paper>
          </Visual>
        ),
      }))}
    />
  );
}

// --- The search in a review's log ---------------------------------------------------------------------------------------------------------

const NEXT_STEPS = ["Duplicates removed", "Records screened", "Reports assessed", "Studies included"];

function ReviewRecord() {
  return (
    <Visual
      className="grid items-center gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
      label={`The search log of a review, with one search made on ${SEARCH.on}: ${LOG.map((s) => `${s.name}, ${number(s.total!)} records`).join("; ")}. The PRISMA diagram starts from it: ${number(IDENTIFIED)} records identified, then ${NEXT_STEPS.join(", ").toLowerCase()}.`}
    >
      <Sheet title="Search log" note={SEARCH.on}>
        {LOG.map((s) => (
          <div key={s.name} className="border-b border-line px-4 py-4 last:border-b-0">
            <p className="flex items-baseline justify-between gap-3 text-[15px] font-semibold">{s.name}<span className="tabular-nums">{number(s.total!)}</span></p>
            <p className="mt-1 break-words font-mono text-xs leading-relaxed text-ink-muted">{s.query}</p>
          </div>
        ))}
      </Sheet>
      <div className="text-center">
        <p className="mb-2.5 text-[13px] font-semibold text-ink-soft">PRISMA diagram</p>
        <div className="rounded-control border-2 border-accent-ocean bg-surface px-3 py-3 shadow-raised">
          <p className="text-[13px] leading-snug text-ink-soft">Records identified</p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums leading-none tracking-tight">{number(IDENTIFIED)}</p>
        </div>
        {NEXT_STEPS.map((t) => (
          <div key={t}>
            <ArrowDown className="mx-auto my-1 h-4 w-4 text-accent-ocean" strokeWidth={2.25} />
            <p className="rounded-control border border-dashed border-line-strong bg-surface/60 px-3 py-2 text-[13px] text-ink-soft">{t}</p>
          </div>
        ))}
      </div>
    </Visual>
  );
}

export function LiteraturePanels({ does }: { does: (FeaturePoint & { id: string })[] }) {
  const point = (id: string) => does.find((d) => d.id === id)!;
  return (
    <PanelGrid>
      <Panel level="h3" point={point("merged")} tone={TONE} span={7}><OneResult /></Panel>
      <Panel level="h3" point={point("saved")} tone={TONE} span={5}><SavedPaper /></Panel>
      <Panel level="h3" point={point("cited")} tone={TONE} span={5} top><CitedPaper /></Panel>
      <Panel level="h3" point={point("logged")} tone={TONE} span={7}><ReviewRecord /></Panel>
    </PanelGrid>
  );
}
