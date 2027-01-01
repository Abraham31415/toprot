"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ClipboardCopy, FileText, ListChecks, MessageSquareText, PenLine, ShieldCheck, Sigma, Tags, Telescope } from "lucide-react";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import { TASK_LABEL, type AnalystTask } from "@/lib/datastudio/ai";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import { queueForWriting } from "@/lib/writing/send-to-writing";
import { askAnalyst, draftObjectiveResults, fixFlaggedNumbers, manuscriptsForSending, type AnalystAnswer } from "@/app/studies/[id]/data/ai-actions";
import type { SavedAnalysis } from "@/app/studies/[id]/data/actions";

const newKey = () => crypto.randomUUID();

// What each card says. TASK_LABEL stays the full wording: it goes to the AI and names the card for screen readers.
const TASKS: { id: AnalystTask; icon: typeof Sigma; title: string; line: string }[] = [
  { id: "interpret", icon: MessageSquareText, title: "Explain the results", line: "In plain language" },
  { id: "results", icon: PenLine, title: "Results paragraph", line: "A draft for your manuscript" },
  { id: "methods", icon: Sigma, title: "Methods text", line: "The statistics you used" },
  { id: "assumptions", icon: ListChecks, title: "Assumptions and warnings", line: "What they mean here" },
  { id: "caption", icon: Tags, title: "Captions", line: "For tables and figures" },
  { id: "next_steps", icon: Telescope, title: "What to do next", line: "More analyses or charts" },
];

/** AI Research Analyst tab: one result, or every result that answers one objective. Clearly separated from computed output. */
export function Analyst({ studyId, analyses, canUse, initialId, objectives = [] }: { studyId: string; analyses: SavedAnalysis[]; canUse: boolean; initialId?: string | null; objectives?: ObjectiveOption[] }) {
  const done = analyses.filter((a) => a.status === "completed");
  const linked = objectives.filter((o) => done.some((a) => a.objective_ref === o.ref));
  const [scope, setScope] = useState<"one" | "objective">("one");
  const [id, setId] = useState<string>(initialId ?? done[0]?.id ?? "");
  const [objective, setObjective] = useState<string>(linked[0]?.ref ?? "");
  const [task, setTask] = useState<AnalystTask>("interpret");
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<AiMode>("standard");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AnalystAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true); setError(null); setAnswer(null);
    const r = scope === "objective" ? await draftObjectiveResults(studyId, objective, newKey(), mode) : await askAnalyst(studyId, id, task, q, newKey(), mode);
    setBusy(false);
    if (!r.ok) setError(r.error); else setAnswer(r.data);
  }
  if (!done.length) return <p className="type-support">Run an analysis first.</p>;
  const ready = scope === "objective" ? !!objective : !!id;
  const field = "mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm font-normal";
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        {linked.length > 0 && (
          <div role="radiogroup" aria-label="What to write about" className="inline-flex overflow-hidden rounded-control border border-line-strong text-sm">
            {([["one", "One result"], ["objective", "An objective"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={scope === k} onClick={() => { setScope(k); setAnswer(null); }}
                className={`px-3 py-2 ${scope === k ? "bg-primary text-white" : "bg-surface text-ink-soft hover:bg-hover"}`}>{l}</button>
            ))}
          </div>
        )}
        {scope === "objective" ? (
          <label className="type-label min-w-0 flex-1 basis-64">Objective<select value={objective} onChange={(e) => { setObjective(e.target.value); setAnswer(null); }} className={field}>
            {linked.map((o) => <option key={o.ref} value={o.ref}>{o.short}: {o.description.length > 70 ? `${o.description.slice(0, 70)}…` : o.description} ({done.filter((a) => a.objective_ref === o.ref).length})</option>)}
          </select></label>
        ) : (
          <label className="type-label min-w-0 flex-1 basis-64">Result<select value={id} onChange={(e) => { setId(e.target.value); setAnswer(null); }} className={field}>{done.map((a) => <option key={a.id} value={a.id}>{a.title} ({new Date(a.created_at).toLocaleDateString("en-GB")})</option>)}</select></label>
        )}
      </div>
      {scope === "one" && (
        <>
          <fieldset>
            <legend className="type-label">What should it write?</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TASKS.map(({ id: t, icon: Icon, title, line }) => (
                <label key={t} className={`flex cursor-pointer items-start gap-3 rounded-control border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary ${task === t ? "border-primary bg-surface-soft" : "border-line hover:border-line-strong hover:bg-hover"}`}>
                  <input type="radio" name="task" className="sr-only" aria-label={TASK_LABEL[t]} checked={task === t} onChange={() => setTask(t)} />
                  <Icon className={`mt-0.5 h-4 w-4 flex-none ${task === t ? "text-primary" : "text-ink-muted"}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className={`block text-sm font-medium ${task === t ? "text-primary-hover" : "text-ink"}`}>{title}</span>
                    <span className="block text-xs text-ink-muted">{line}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="type-label block">Anything to add (optional)<textarea rows={2} maxLength={800} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. This was a prespecified primary analysis." className={field} /></label>
        </>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line pt-4">
        <div className="min-w-0 max-w-md"><AiModeSwitch value={mode} onChange={setMode} disabled={busy} /></div>
        <AiButton label={scope === "objective" ? "Draft results for this objective" : "Ask the analyst"} busyLabel="Writing..." busy={busy} disabled={!canUse || !ready} onClick={() => void ask()} tone="primary" size="md" />
      </div>
      {!canUse && <p className="type-caption">Editors and owners can use the AI analyst.</p>}
      <AiError message={error} />
      {answer && <AnswerCard studyId={studyId} answer={answer} objectiveRef={scope === "objective" ? objective : null} mode={mode} onChange={setAnswer} canSend={canUse} />}
    </div>
  );
}

/** "Explain", "Draft results text" and "Captions" right on a saved result, so nobody needs to switch tabs. */
export function ResultAi({ studyId, analysisId, canUse }: { studyId: string; analysisId: string; canUse: boolean }) {
  const [mode, setMode] = useState<AiMode>("standard");
  const [busy, setBusy] = useState<AnalystTask | null>(null);
  const [answer, setAnswer] = useState<AnalystAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canUse) return null;
  async function run(task: AnalystTask) {
    setBusy(task); setError(null); setAnswer(null);
    const r = await askAnalyst(studyId, analysisId, task, "", newKey(), mode);
    setBusy(null);
    if (!r.ok) setError(r.error); else setAnswer(r.data);
  }
  return (
    <div className="space-y-2 rounded-control border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <AiButton label="Explain" busyLabel="Explaining..." busy={busy === "interpret"} disabled={!!busy} onClick={() => void run("interpret")} />
        <AiButton label="Draft results text" busyLabel="Drafting..." busy={busy === "results"} disabled={!!busy} onClick={() => void run("results")} />
        <AiButton label="Captions" busyLabel="Drafting..." busy={busy === "caption"} disabled={!!busy} onClick={() => void run("caption")} />
        <AiModeSwitch value={mode} onChange={setMode} disabled={!!busy} />
      </div>
      <AiError message={error} />
      {answer && <AnswerCard studyId={studyId} answer={answer} objectiveRef={null} mode={mode} onChange={setAnswer} canSend />}
    </div>
  );
}

/** An AI answer: the label, the number check (with a one-tap fix), the text, Copy, Send to Writing and exactly what was sent. */
export function AnswerCard({ studyId, answer, objectiveRef, mode, onChange, canSend }: {
  studyId: string; answer: AnalystAnswer; objectiveRef: string | null; mode: AiMode; onChange: (a: AnalystAnswer) => void; canSend: boolean;
}) {
  const [fixing, setFixing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function fix() {
    setFixing(true); setError(null);
    const r = await fixFlaggedNumbers(studyId, answer.analyses.map((a) => a.id), objectiveRef, answer.text, newKey(), mode);
    setFixing(false);
    if (!r.ok) setError(r.error); else onChange({ ...r.data, task: answer.task });
  }
  return (
    <article className="rounded-card border-2 border-dashed border-cobalt/30 bg-surface p-4" aria-label="AI-written text">
      <AiLabel note="Written by AI from your computed results and your protocol. Every number is checked against the results, but the wording is AI's, so read it before you use it." />
      {answer.untraced.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-start gap-2 rounded-control border border-warning-line bg-warning-bg p-2 text-sm text-warning-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
          <p className="min-w-0 flex-1">These numbers are not in the computed results and may be wrong: {answer.untraced.join(", ")}.</p>
          <AiButton label="Fix the numbers" busyLabel="Fixing..." busy={fixing} onClick={() => void fix()} />
        </div>
      ) : <p className="mt-3 flex gap-2 text-sm text-success-ink"><ShieldCheck className="h-4 w-4" aria-hidden="true" />Every number in this text was found in the computed results.</p>}
      <AiError message={error} className="mt-2" />
      <div className="mt-3 space-y-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">{answer.text}</div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => navigator.clipboard.writeText(answer.text)}><ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />Copy</button>
        {canSend && <SendToWriting studyId={studyId} answer={answer} />}
      </div>
      <details className="mt-3 text-xs"><summary className="cursor-pointer text-ink-muted">Exactly what was sent to the AI</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-canvas p-2 text-ink-soft">{answer.sent}</pre></details>
    </article>
  );
}

/** Puts the text, and the linked tables of the results it is about, at the end of a manuscript the person picks. */
function SendToWriting({ studyId, answer }: { studyId: string; answer: AnalystAnswer }) {
  const router = useRouter();
  const [items, setItems] = useState<{ id: string; title: string }[] | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withTables = answer.task === "results" || answer.task === "objective";
  async function open() {
    setBusy(true); setError(null);
    const r = await manuscriptsForSending(studyId);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setItems(r.items); setPick(r.items[0]?.id ?? "");
  }
  function send() {
    if (!pick) return;
    setBusy(true);
    queueForWriting(pick, { text: answer.text, analyses: withTables ? answer.analyses : [] });
    router.push(`/studies/${studyId}/writing/${pick}`);
  }
  if (!items) {
    return (
      <>
        <button type="button" disabled={busy} onClick={() => void open()} className="inline-flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50"><FileText className="h-3.5 w-3.5" aria-hidden="true" />Send to Writing</button>
        {error && <p role="alert" className="w-full text-xs text-danger-ink">{error}</p>}
      </>
    );
  }
  if (!items.length) return <p className="text-xs text-ink-soft">This project has no manuscript yet. Start one in Writing first.</p>;
  return (
    <div className="flex w-full flex-wrap items-center gap-2 text-xs">
      <label className="min-w-0 flex-1">Manuscript
        <select value={pick} onChange={(e) => setPick(e.target.value)} className="ml-1 max-w-full rounded border border-line-strong px-2 py-1">{items.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select>
      </label>
      <button type="button" disabled={busy || !pick} onClick={send} className="rounded-md bg-cobalt px-3 py-1.5 font-medium text-white disabled:opacity-50">{busy ? "Opening..." : withTables ? "Add text and tables at the end" : "Add text at the end"}</button>
    </div>
  );
}
