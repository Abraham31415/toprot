"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ClipboardCopy, FileText, Lightbulb, ShieldCheck } from "lucide-react";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import type { AnalystTask } from "@/lib/datastudio/ai";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import { queueForWriting } from "@/lib/writing/send-to-writing";
import { askAnalyst, chatAboutResult, draftObjectiveResults, fixFlaggedNumbers, manuscriptsForSending, type AnalystAnswer } from "@/app/studies/[id]/data/ai-actions";

const newKey = () => crypto.randomUUID();


// The quick starts: a tap asks for one of these about the result. The conversation then goes on in the person's own words.
const STARTS: { id: AnalystTask; label: string }[] = [
  { id: "interpret", label: "Explain" }, { id: "results", label: "Results text" }, { id: "methods", label: "Methods text" },
  { id: "assumptions", label: "Assumptions" }, { id: "caption", label: "Captions" }, { id: "next_steps", label: "What next" },
];
type Turn = { id: string; asked: string; answer: AnalystAnswer; objectiveRef: string | null };

/**
 * AI about one saved result, as a conversation under the result. Quick starts (explain, results and methods text, assumptions,
 * captions, what next and, when the result answers an objective, that objective's results from every result linked to it), then any
 * question with follow-ups. Every answer's numbers are checked against the computed results. AI can propose an analysis to run; the
 * person runs it. Clearly separated from computed output.
 */
export function ResultAi({ studyId, analysisId, canUse, objective = null, objectiveResults = 0 }: {
  studyId: string; analysisId: string; canUse: boolean;
  /** The objective this result answers, if any, and how many saved results answer it. */
  objective?: ObjectiveOption | null; objectiveResults?: number;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<AiMode>("standard");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canUse) return null;

  async function go(asked: string, key: string, call: () => Promise<{ ok: true; data: AnalystAnswer } | { ok: false; error: string }>, objectiveRef: string | null = null) {
    setBusy(key); setError(null);
    const r = await call().catch(() => ({ ok: false as const, error: "The request did not get through. Check your connection and try again." }));
    setBusy(null);
    if (!r.ok) { setError(r.error); return false; }
    setTurns((t) => [...t, { id: newKey(), asked, answer: r.data, objectiveRef }]);
    return true;
  }
  const start = (t: AnalystTask, label: string) => void go(label, t, () => askAnalyst(studyId, analysisId, t, "", newKey(), mode));
  const drafts = () => objective && void go(`Results for ${objective.short}`, "objective", () => draftObjectiveResults(studyId, objective.ref, newKey(), mode), objective.ref);
  async function send() {
    const question = q.trim();
    if (!question) return;
    const history = turns.map((t) => ({ q: t.asked, a: t.answer.text }));
    if (await go(question, "ask", () => chatAboutResult(studyId, analysisId, history, question, newKey(), mode))) setQ("");
  }
  const patch = (id: string, answer: AnalystAnswer) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, answer } : t)));

  return (
    <section aria-label="AI about this result" className="space-y-3 rounded-control border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        {STARTS.map((x) => <AiButton key={x.id} label={x.label} busyLabel="Writing..." busy={busy === x.id} disabled={!!busy} onClick={() => start(x.id, x.label)} />)}
        {objective && <AiButton label={`Results for ${objective.short}`} busyLabel="Writing..." busy={busy === "objective"} disabled={!!busy} onClick={drafts}
          title={objectiveResults > 1 ? `From all ${objectiveResults} results that answer it` : undefined} />}
      </div>
      {turns.map((t) => (
        <div key={t.id} className="space-y-2">
          <p className="ml-auto w-fit max-w-[85%] rounded-card bg-surface-soft px-3 py-2 text-sm text-ink">{t.asked}</p>
          <AnswerCard studyId={studyId} answer={t.answer} objectiveRef={t.objectiveRef} mode={mode} onChange={(a) => patch(t.id, a)} canSend />
        </div>
      ))}
      <AiError message={error} />
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className="sr-only" htmlFor={`ask-${analysisId}`}>Ask about this result</label>
        <textarea id={`ask-${analysisId}`} rows={2} maxLength={800} value={q} onChange={(e) => setQ(e.target.value)} disabled={!!busy}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
          placeholder={turns.length ? "Ask a follow-up, or ask to shorten or reword" : "Ask anything about this result, such as why an interval is wide"}
          className="w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AiModeSwitch value={mode} onChange={setMode} disabled={!!busy} />
          <AiButton type="submit" label="Ask" busyLabel="Thinking..." busy={busy === "ask"} disabled={!!busy || !q.trim()} tone="primary" size="md" />
        </div>
      </form>
    </section>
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
      {answer.suggested && (
        <p className="mt-3 flex items-start gap-2 rounded-control border border-info-line bg-info-bg px-2 py-1.5 text-sm text-info-ink">
          <Lightbulb className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
          <span>{answer.suggested.saved
            ? `Suggested for ${answer.suggested.to === "analyse" ? "the Statistical Laboratory" : "Prepare"}: ${answer.suggested.title}. It waits there for you to open or dismiss; nothing runs by itself.`
            : `Suggested: ${answer.suggested.title}. It could not be saved to the analysis log yet, so set it up yourself.`}</span>
        </p>
      )}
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
