"use client";

import { creditsText } from "@/lib/ai/credits-text";
import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Check, Loader2, Pencil, X } from "lucide-react";
import { AiButton, AiError } from "@/components/ai";
import { Button } from "@/components/ds";
import { Hint } from "@/components/ds/hint";
import { analyseWithAi, askAboutPlan, type AnalyseResponse, type PlanAnswer } from "@/app/studies/[id]/data/analyse-actions";
import { ADJUST_RULES, DEFAULT_CUTOFF, FACTOR_MEASURE, PER_COEFFICIENT, isFactorTable, modelRoom, roomLine, ruleOf } from "@/lib/datastudio/engine/adjust";
import { drawsWith, planFromProtocol, proposalSummary, type FigureProposal, type Proposal } from "@/lib/datastudio/analyse/plan";
import { MAX_AIM, MAX_EXTRA, MAX_QUESTION } from "@/lib/datastudio/analyse/send";
import { METHOD_BY_ID } from "@/lib/datastudio/engine/registry";
import { TIER_NAME } from "@/lib/datastudio/entitlements";
import { describeColumns } from "@/lib/datastudio/prepare/columns";
import type { PlannedItem } from "@/lib/datastudio/planned";
import type { Dataset } from "@/lib/datastudio/types";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import { keep, kept } from "@/lib/datastudio/keep-place";

// "Analyse with AI": a panel beside the Statistical Laboratory. Step 1: the plan, one analysis per objective of the protocol (or, without
// one, for the aim the person writes), proposed by AI or taken from the protocol's planned analyses. Step 2: the person ticks, changes or
// drops each one and runs the ticked ones; ToProt's engine computes every number, and a result linked to an objective fills the
// dissertation's results for that objective. See docs/DATA_STUDIO.md.

const BUTTON = "analyse-with-ai";
export function AnalyseLine({ open, onToggle, planned }: { open: boolean; onToggle: () => void; planned: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <AiButton id={BUTTON} label="Analyse with AI" aria-expanded={open} aria-controls="analyse-panel" onClick={onToggle} />
      {planned > 0 && !open && <span className="type-caption">{planned} planned analys{planned === 1 ? "is" : "es"} not run yet</span>}
    </div>
  );
}

export type RunState = { at: "idle" } | { at: "running" } | { at: "done"; resultId: string } | { at: "error"; error: string };
type Row = Proposal & { id: string; ticked: boolean; run: RunState };
/** A figure's columns as one line: "Age (years) by Sex". */
function figureSummary(f: FigureProposal, labelOf: (n: string) => string): string {
  const x = f.spec, l = (n?: string) => (n ? labelOf(n) : "");
  const main = x.kind === "scatter" ? `${l(x.y)} against ${l(x.x)}` : x.kind === "heatmap" || x.kind === "yesno" ? (x.variables ?? []).map(l).join(", ") : l(x.y) || l(x.x);
  return [main, x.group && `by ${l(x.group)}`, x.kind === "bar" && x.stat === "percent" && "as percentages"].filter(Boolean).join(" ");
}
type KeptPlan = { rows: Row[]; figures?: FigureProposal[]; note: { message: string; left: string[] } | null; sent: { text: string; private: number; more: number; credits: number } | null };
const session = () => { try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; } };
/** A kept plan as this panel wrote it: rows with a method, settings and a run state. */
function isKeptPlan(x: unknown): x is KeptPlan {
  const k = x as Partial<KeptPlan> | null;
  return !!k && Array.isArray(k.rows) && k.rows.length > 0 && k.rows.every((r) => !!r && typeof r.id === "string" && typeof r.method === "string" && !!r.params && typeof r.params === "object" && !!r.run && typeof r.run.at === "string");
}
const beside = () => window.matchMedia("(min-width: 1024px)").matches;

export function AnalysePanel(p: {
  open: boolean; onClose: () => void; studyId: string; datasetId: string; versionId: string; dataset: Dataset; tier: unknown; freePlan: boolean;
  objectives: ObjectiveOption[]; planned: PlannedItem[]; roles: { exposures: string[]; covariates: string[] } | null; canRun: boolean; unsaved: number;
  /** Opens the analysis form on a proposal, to change it before running. */
  onChange: (proposal: Proposal) => void;
  /** Runs one proposal as an ordinary analysis, linked to its objective. */
  onRun: (proposal: Proposal) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  onOpen: (resultId: string) => void;
  /** Opens the Visualization Studio on a proposed figure, to draw it from the data. */
  onDraw: (figure: FigureProposal) => void;
}) {
  const { dataset } = p;
  const hasProtocol = p.objectives.length > 0;
  const [aim, setAim] = useState(""), [outcome, setOutcome] = useState(""), [extra, setExtra] = useState("");
  // A plan already made for this version comes back after a reload, so a proposal paid for is never lost. Read once: the panel is
  // only drawn after the dataset has loaded in the browser, so there is no server render to match.
  const [saved] = useState(() => kept(session(), p.versionId, isKeptPlan));
  const [rows, setRows] = useState<Row[] | null>(saved ? saved.rows.map((r) => ({ ...r, run: r.run.at === "running" ? { at: "idle" } : r.run })) : null);
  const [figures, setFigures] = useState<FigureProposal[]>(saved?.figures ?? []);
  const [note, setNote] = useState<{ message: string; left: string[] } | null>(saved?.note ?? null);
  const [sent, setSent] = useState<{ text: string; private: number; more: number; credits: number } | null>(saved?.sent ?? null);
  useEffect(() => { keep(session(), p.versionId, rows ? { rows, figures, note, sent } : null); }, [p.versionId, rows, figures, note, sent]);
  const [busy, setBusy] = useState(false), [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null), body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); if (p.open) title.current?.focus({ preventScroll: true }); }, [p.open, rows === null]);

  const columns = useMemo(() => describeColumns(dataset).filter((c) => c.kind !== "private" && c.kind !== "empty"), [dataset]);
  const labelOf = useMemo(() => { const m = new Map(dataset.variables.map((v) => [v.name, v.label?.trim() || v.name])); return (n: string) => m.get(n) ?? n; }, [dataset]);
  const fromPlan = useMemo(() => planFromProtocol(p.planned, dataset, p.tier, p.roles), [p.planned, dataset, p.tier, p.roles]);
  const close = () => { p.onClose(); document.getElementById(BUTTON)?.focus(); };
  const toRows = (list: Proposal[]): Row[] => list.map((x) => ({ ...x, id: crypto.randomUUID(), ticked: !x.locked, run: { at: "idle" } }));
  const ready = hasProtocol || aim.trim().length >= 10;

  async function propose() {
    setBusy(true); setError(null);
    const r: AnalyseResponse = await analyseWithAi(p.studyId, p.datasetId, p.versionId, { aim: hasProtocol ? undefined : aim.trim(), outcome: outcome || undefined, extra: extra.trim() || undefined }, crypto.randomUUID())
      .catch(() => ({ ok: false as const, error: "The request did not get through. Check your connection and try again." }));
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setRows(toRows(r.plan.proposals)); setFigures(r.plan.figures); setNote({ message: r.plan.message, left: r.plan.left });
    setSent((s) => ({ text: r.sent, private: r.private, more: r.more, credits: (s?.credits ?? 0) + r.credits }));
  }
  // Follow-up questions about the plan on screen. A change AI proposes is shown under its answer, and joins the plan only when the
  // person adds it; it replaces a row for the same objective and method that has not run yet.
  type Turn = { q: string; a: string; changes: Proposal[]; figures: FigureProposal[]; added: boolean };
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState(""), [asking, setAsking] = useState(false);
  async function ask() {
    if (!rows || question.trim().length < 2) return;
    setAsking(true); setError(null);
    const plan = [
      ...rows.map((r) => ({ objective: r.objectiveRef ? heading(r.objectiveRef).slice(0, 300) : "", method: r.methodLabel.slice(0, 80), summary: proposalSummary(r, labelOf).slice(0, 600), reason: r.reason.slice(0, 400) })),
      ...figures.map((f) => ({ objective: f.objectiveRef ? heading(f.objectiveRef).slice(0, 300) : "", method: `Figure: ${f.label}`.slice(0, 80), summary: figureSummary(f, labelOf).slice(0, 600), reason: f.reason.slice(0, 400) })),
    ].slice(0, 30);
    const r: PlanAnswer = await askAboutPlan(p.studyId, p.datasetId, p.versionId, { question: question.trim(), plan, turns: turns.slice(-4).map((t) => ({ q: t.q, a: t.a.slice(0, 2000) })), aim: hasProtocol ? undefined : aim.trim() || undefined }, crypto.randomUUID())
      .catch(() => ({ ok: false as const, error: "The question did not get through. Check your connection and try again." }));
    setAsking(false);
    if (!r.ok) { setError(r.error); return; }
    setTurns((t) => [...t, { q: question.trim(), a: r.answer, changes: r.changes, figures: r.figures, added: false }]); setQuestion("");
    setSent((s) => ({ text: r.sent, private: s?.private ?? 0, more: s?.more ?? 0, credits: (s?.credits ?? 0) + r.credits }));
  }
  function addChanges(i: number) {
    const t = turns[i];
    setRows((rs) => {
      let out = [...(rs ?? [])];
      for (const c of toRows(t.changes)) {
        const at = out.findIndex((x) => x.run.at !== "done" && x.objectiveRef === c.objectiveRef && x.method === c.method);
        out = at >= 0 ? out.map((x, k) => (k === at ? c : x)) : [...out, c];
      }
      return out;
    });
    // A figure from a question replaces the plan's figure of the same kind for that objective.
    setFigures((fs) => t.figures.reduce((out, f) => [...out.filter((x) => !(x.objectiveRef === f.objectiveRef && x.spec.kind === f.spec.kind)), f], fs));
    setTurns((ts) => ts.map((x, k) => (k === i ? { ...x, added: true } : x)));
  }
  const usePlan = () => { setRows(toRows(fromPlan)); setFigures([]); setNote({ message: "These are the analyses planned in your protocol that this dataset can run.", left: [] }); setSent(null); setError(null); };
  const patch = (id: string, f: (r: Row) => Row) => setRows((rs) => rs?.map((r) => (r.id === id ? f(r) : r)) ?? rs);

  async function runTicked() {
    if (!rows) return;
    setRunning(true); setError(null);
    for (const r of rows.filter((x) => x.ticked && !x.locked && x.run.at !== "done")) {
      patch(r.id, (x) => ({ ...x, run: { at: "running" } }));
      const out = await p.onRun(r).catch(() => ({ ok: false as const, error: "The analysis did not get through. Check your connection and try again." }));
      patch(r.id, (x) => ({ ...x, ticked: !out.ok, run: out.ok ? { at: "done", resultId: out.id } : { at: "error", error: out.error } }));
    }
    setRunning(false);
  }

  const byObjective = useMemo(() => {
    const m = new Map<string, { rows: Row[]; figures: FigureProposal[] }>();
    const at = (k: string) => { if (!m.has(k)) m.set(k, { rows: [], figures: [] }); return m.get(k)!; };
    for (const r of rows ?? []) at(r.objectiveRef ?? "").rows.push(r);
    if (rows) for (const f of figures) at(f.objectiveRef ?? "").figures.push(f);
    // Objectives in the protocol's order, then what belongs to none.
    const order = [...p.objectives.map((o) => o.ref), ""];
    return [...m.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  }, [rows, figures, p.objectives]);
  const heading = (ref: string) => { const o = p.objectives.find((x) => x.ref === ref); return o ? `${o.short}: ${o.description}` : hasProtocol ? "Not tied to an objective" : "For your aim"; };
  const ticked = rows?.filter((r) => r.ticked && !r.locked && r.run.at !== "done").length ?? 0;
  const done = rows?.filter((r) => r.run.at === "done").length ?? 0;
  const uncovered = rows ? p.objectives.filter((o) => !rows.some((r) => r.objectiveRef === o.ref)) : [];

  return (
    <aside id="analyse-panel" aria-label="Analyse with AI" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className={`${p.open ? "flex" : "hidden"} fixed inset-0 z-50 flex-col bg-surface sm:left-auto sm:w-[420px] sm:border-l sm:border-line sm:shadow-raised lg:sticky lg:inset-auto lg:top-4 lg:z-auto lg:max-h-[calc(100dvh-2rem)] lg:w-auto lg:self-start lg:rounded-card lg:border lg:shadow-card`}>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h2 ref={title} tabIndex={-1} className="type-card flex-1 outline-none">Analyse with AI</h2>
        <button type="button" onClick={close} aria-label="Close" className="rounded-control p-2 text-ink-soft hover:bg-hover"><X className="h-4 w-4" /></button>
      </div>
      <div ref={body} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
        <ol className="flex gap-2 text-xs font-medium" aria-label="Steps">
          <li className={`rounded-full px-2 py-0.5 ${rows === null ? "bg-primary text-white" : "bg-surface-soft text-ink-soft"}`}>1. Plan</li>
          <li className={`rounded-full px-2 py-0.5 ${rows !== null ? "bg-primary text-white" : "bg-surface-soft text-ink-soft"}`}>2. Check and run</li>
        </ol>
        {rows === null ? (
          <div className="space-y-3">
            {hasProtocol ? (
              <p className="text-sm text-ink">One analysis for each of your protocol&apos;s {p.objectives.length} objective{p.objectives.length === 1 ? "" : "s"}, with its variables filled in.</p>
            ) : (
              <>
                <label className="type-label block">Your aim, in one sentence
                  <textarea value={aim} onChange={(e) => setAim(e.target.value)} rows={2} maxLength={MAX_AIM} disabled={busy} placeholder="What factors are linked to poor vision in people with diabetes?" className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm font-normal" /></label>
                <label className="type-label block">Your main outcome
                  <select value={outcome} onChange={(e) => setOutcome(e.target.value)} disabled={busy} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm font-normal"><option value="">Choose a column (optional)</option>{columns.map((c) => <option key={c.name} value={c.name}>{c.label !== c.name ? `${c.label} (${c.name})` : c.name}</option>)}</select></label>
              </>
            )}
            <label className="type-label block">Anything else to include (optional)
              <input value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={MAX_EXTRA} disabled={busy} placeholder="Also compare visual acuity by sex" className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-1.5 text-sm font-normal" /></label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <AiButton tone={p.freePlan ? "secondary" : "primary"} size="md" label="Propose analyses" busyLabel="Planning..." busy={busy} disabled={!ready} onClick={() => void propose()} />
              {fromPlan.length > 0 && <Button size="sm" variant={p.freePlan ? "primary" : "secondary"} disabled={busy} onClick={usePlan}>Use the protocol&apos;s plan</Button>}
            </div>
            <p className="type-caption">{fromPlan.length ? "Proposing uses AI credits. The protocol's plan does not." : "Uses AI credits."}</p>
            <AiError message={error} />
            <Hint>
              <p>AI chooses the method and the columns for each objective and says why. It never sees your rows or calculates anything: ToProt&apos;s own engine computes every number when you run.</p>
              <p>A result linked to an objective fills that objective&apos;s results in your dissertation.</p>
            </Hint>
          </div>
        ) : (
          <div className="space-y-4" aria-live="polite">
            {note?.message && <p className="text-sm text-ink">{note.message}</p>}
            {p.unsaved > 0 && <p className="rounded-control border border-warning-line bg-warning-bg p-2 text-sm text-warning-ink">Save your {p.unsaved} unsaved step{p.unsaved === 1 ? "" : "s"} first. Analyses run on a saved version.</p>}
            {byObjective.map(([ref, { rows: list, figures: figs }]) => (
              <section key={ref || "none"} className="space-y-1">
                <h3 className="line-clamp-2 text-xs font-medium text-ink-soft">{heading(ref)}</h3>
                <ul className="divide-y divide-line rounded-control border border-line">
                  {list.map((r) => (
                    <li key={r.id} className="space-y-1 px-3 py-2">
                      <div className="flex items-start gap-2">
                        {r.run.at === "done" ? <Check className="mt-0.5 h-4 w-4 flex-none text-success-ink" aria-label="Run" />
                          : r.run.at === "running" ? <Loader2 className="mt-0.5 h-4 w-4 flex-none animate-spin text-ink-soft" aria-label="Running" />
                          : <input type="checkbox" checked={r.ticked} disabled={r.locked || running} onChange={(e) => patch(r.id, (x) => ({ ...x, ticked: e.target.checked }))} aria-label={`Run ${r.methodLabel}`} className="mt-1" />}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink">{r.methodLabel}{r.locked && <span className="ml-2 rounded-full bg-surface-soft px-2 py-0.5 text-xs font-normal text-ink-soft">Needs {TIER_NAME[METHOD_BY_ID.get(r.method)!.tier]}</span>}</p>
                          <p className="type-caption break-words">{proposalSummary(r, labelOf)}</p>
                          {drawsWith(r.method) && <p className="type-caption">Comes with {drawsWith(r.method)}.</p>}
                          {isFactorTable(r.method) && <AdjustNote dataset={dataset} method={r.method} params={r.params} done={r.run.at === "done"} />}
                        </div>
                        {r.run.at === "done" ? <button type="button" onClick={() => { p.onOpen((r.run as { resultId: string }).resultId); if (!beside()) p.onClose(); }} className="flex-none text-xs text-primary hover:underline">Open</button>
                          : <button type="button" disabled={running || r.locked} onClick={() => { p.onChange(r); if (!beside()) p.onClose(); }} className="inline-flex flex-none items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50"><Pencil className="h-3 w-3" aria-hidden="true" />Change</button>}
                      </div>
                      {r.reason && <p className="text-sm text-ink-soft">{r.reason}</p>}
                      {r.checkFirst && <p className="type-caption">Check first: {r.checkFirst}</p>}
                      {r.run.at === "error" && <p role="alert" className="text-sm text-danger-ink">{r.run.error}</p>}
                    </li>
                  ))}
                  {figs.map((f, i) => (
                    <li key={`figure-${i}`} className="space-y-1 px-3 py-2">
                      <div className="flex items-start gap-2">
                        <BarChart3 className="mt-0.5 h-4 w-4 flex-none text-ink-soft" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink">Figure: {f.label}</p>
                          <p className="type-caption break-words">{figureSummary(f, labelOf)}</p>
                        </div>
                        <button type="button" onClick={() => { p.onDraw(f); if (!beside()) p.onClose(); }} className="flex-none text-xs text-primary hover:underline">Draw</button>
                      </div>
                      {f.reason && <p className="text-sm text-ink-soft">{f.reason}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {!rows.length && <p className="text-sm text-ink">Nothing could be proposed for this dataset.</p>}
            {uncovered.length > 0 && <p className="type-caption">No analysis proposed for {uncovered.map((o) => o.short).join(", ")}.</p>}
            {note && note.left.length > 0 && (
              <details className="text-sm text-warning-ink"><summary className="cursor-pointer">{note.left.length === 1 ? "One proposal was left out" : `${note.left.length} proposals were left out`}</summary>
                <ul className="mt-1 list-disc space-y-1 pl-5">{note.left.map((l, i) => <li key={i}>{l}</li>)}</ul></details>
            )}
            <section aria-label="Questions about this plan" className="space-y-2">
              {turns.map((t, i) => (
                <div key={i} className="space-y-1 text-sm">
                  <p className="font-medium text-ink">{t.q}</p>
                  <p className="whitespace-pre-wrap text-ink-soft">{t.a}</p>
                  {t.changes.length + t.figures.length > 0 && (
                    <div className="rounded-control border border-line p-2">
                      <ul className="space-y-1">
                        {t.changes.map((c, k) => <li key={k} className="type-caption"><span className="font-medium text-ink">{c.methodLabel}:</span> {proposalSummary(c, labelOf)}</li>)}
                        {t.figures.map((f, k) => (
                          <li key={`f${k}`} className="type-caption"><span className="font-medium text-ink">Figure: {f.label}:</span> {figureSummary(f, labelOf)}{f.reason && <span className="block">{f.reason}</span>}
                            <button type="button" onClick={() => { p.onDraw(f); if (!beside()) p.onClose(); }} className="ml-2 text-xs font-medium text-primary hover:underline">Draw</button></li>
                        ))}
                      </ul>
                      {t.added ? <p className="type-caption mt-1 text-success-ink">Added to the plan.</p>
                        : <button type="button" onClick={() => addChanges(i)} className="mt-1 text-sm font-medium text-primary hover:underline">{t.changes.length + t.figures.length === 1 ? "Add to the plan" : `Add these ${t.changes.length + t.figures.length} to the plan`}</button>}
                    </div>
                  )}
                </div>
              ))}
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
                <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={MAX_QUESTION} disabled={asking || running} aria-label="Ask about this plan"
                  placeholder="Ask about this plan, such as why a factor is left out" className="min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-3 py-1.5 text-sm" />
                <AiButton size="sm" label="Ask" busyLabel="Asking..." busy={asking} disabled={question.trim().length < 2 || running} onClick={() => void ask()} />
              </form>
            </section>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button size="sm" disabled={!ticked || running || !p.canRun || p.unsaved > 0} loading={running} onClick={() => void runTicked()}>Run {ticked || ""} {ticked === 1 ? "analysis" : "analyses"}</Button>
              <button type="button" disabled={running} onClick={() => { setRows(null); setFigures([]); setNote(null); setTurns([]); }} className="text-sm text-primary hover:underline disabled:opacity-50">Start again</button>
            </div>
            {done > 0 && <p className="type-caption" role="status">{done} run. Each result is in Results and Reporting{hasProtocol ? ", and linked results fill your dissertation under their objective" : ""}.</p>}
            <AiError message={error} />
            {sent && (
              <details className="text-xs text-ink-muted"><summary className="cursor-pointer">What was sent to AI, {creditsText(sent.credits ?? 0)}</summary>
                {(sent.private > 0 || sent.more > 0) && <p className="mt-1">{[sent.private > 0 && `${sent.private} private column${sent.private === 1 ? " was" : "s were"} left out.`, sent.more > 0 && `${sent.more} more column${sent.more === 1 ? " was" : "s were"} left out to keep the request small.`].filter(Boolean).join(" ")}</p>}
                <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-canvas p-2 text-ink">{sent.text}</pre></details>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

/**
 * How a factors table's adjusted model is chosen and how much room the data give it, on the plan itself, so the choice is seen before
 * running. Change opens the form, where "Adjust for" can be switched.
 */
function AdjustNote({ dataset, method, params, done }: { dataset: Dataset; method: string; params: Record<string, unknown>; done: boolean }) {
  const measure = FACTOR_MEASURE[method], rule = ruleOf(params);
  const room = useMemo(() => (rule === "p" ? null : modelRoom(dataset, params, measure, (params.adjusted as string[] | undefined) ?? [])), [dataset, params, measure, rule]);
  const how = rule === "p" ? `the factors with a crude p-value below ${(params.cutoff as number | undefined) ?? DEFAULT_CUTOFF}, chosen when it runs` : ADJUST_RULES.find((x) => x.value === rule)!.label.toLowerCase();
  return (
    <>
      <p className="type-caption">Adjust for: {how}.{done ? "" : " Change to choose another way."}</p>
      {room && <p className={room.per < PER_COEFFICIENT ? "rounded-control bg-warning-bg px-2 py-1 text-xs text-warning-ink" : "type-caption"}>{roomLine(room, measure)}</p>}
    </>
  );
}
