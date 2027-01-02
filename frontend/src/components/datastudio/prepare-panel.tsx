"use client";

import { creditsText } from "@/lib/ai/credits-text";
import { SuggestionList } from "./log-view";
import type { Suggestion } from "@/lib/datastudio/log";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { AiButton, AiError } from "@/components/ai";
import { Button } from "@/components/ds";
import { Hint } from "@/components/ds/hint";
import { prepareWithAi, type PrepareResponse } from "@/app/studies/[id]/data/prepare-actions";
import type { CheckRule, SkipRule } from "@/lib/datastudio/checks";
import { build, withBuilt, type BuildResult, type Draft, type EyeResult } from "@/lib/datastudio/prepare/build";
import { describeColumns, freeName } from "@/lib/datastudio/prepare/columns";
import { eyePairs, type EyePair } from "@/lib/datastudio/prepare/eyes";
import type { Nearest } from "@/lib/datastudio/prepare/plan";
import type { PlannedItem } from "@/lib/datastudio/planned";
import type { Fix, Roles } from "@/lib/datastudio/prepare/ready";
import { findings, ruleChecks, type Finding } from "@/lib/datastudio/prepare/rules";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import { answersText, canSendAnswers, MAX_REQUEST, type Sendable } from "@/lib/datastudio/prepare/send";
import { columnsNamed, eyesAsked, fillFor, rulesTask, stillTask, TASK_GROUPS, type TaskId } from "@/lib/datastudio/prepare/tasks";
import { OP_LABEL, type Operation } from "@/lib/datastudio/transform";
import type { Dataset } from "@/lib/datastudio/types";
import { ChecksCard, CodesCard, EyesCard, ProtocolCard, ReadyCard, StepCard, Warn, type Item } from "./prepare-cards";
import type { ProtocolVarsProp } from "./protocol-links";

// "Prepare with AI": a panel beside the data. The person says what they need, AI or fixed rules propose it, ToProt counts what it would
// make, and only a step the person adds joins the unsaved steps. See docs/DATA_STUDIO.md.

/** What fixed rules find in the data, worked out when the browser is idle so the page opens first. */
export function useFindings(dataset: Dataset | null, skips: SkipRule[] | undefined, saved: CheckRule[], protocol: ProtocolVarsProp | null, plan: PlanProp | null = null): Finding[] {
  const [found, setFound] = useState<Finding[]>([]);
  useEffect(() => {
    if (!dataset) return;
    const go = () => setFound(findings({ dataset, skips: skips ?? [], saved, protocol, plan }, (t, c) => fillFor(t, dataset, protocol?.vars, c, protocol?.definitions)));
    const t = setTimeout(go, 400);
    return () => clearTimeout(t);
  }, [dataset, skips, saved, protocol, plan]);
  return dataset ? found : [];
}

/** The protocol's planned analyses and objectives, for "Ready for each objective". */
export type PlanProp = { items: PlannedItem[]; objectives: ObjectiveOption[]; roles: Roles | null };

const BUTTON = "prepare-with-ai";
/** The one line this adds to the page. */
export function PrepareLine({ found, open, onToggle }: { found: number; open: boolean; onToggle: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <AiButton id={BUTTON} label="Prepare with AI" aria-expanded={open} aria-controls="prepare-panel" onClick={onToggle} />
      {found > 0 && !open && <span className="type-caption">{found} thing{found === 1 ? "" : "s"} to look at in your data</span>}
    </div>
  );
}

type Sent = { text: string; private: number; more: number; credits: number };
type Screen =
  | { at: "start" } | { at: "column" }
  | { at: "question"; question: string; choices: string[] }
  | { at: "answers"; columns: string[]; why: string }
  | { at: "no"; message: string; nearest: Nearest }
  | { at: "work"; items: Item[]; eyes: { pairs: EyePair[]; results: EyeResult[] } | null; checks: CheckRule[] | null; protocol: boolean; ready: boolean; codes: boolean; left: string[]; ai: boolean };
type Work = Extract<Screen, { at: "work" }>;
const WORK: Work = { at: "work", items: [], eyes: null, checks: null, protocol: false, ready: false, codes: false, left: [], ai: false };
const BY_RULES = new Set<TaskId>(["eyes", "protocol", "ready", "codes"]);

const MYSELF: Partial<Record<TaskId, string>> = { any: "Choose the columns myself", composite: "Choose the columns myself", count: "Choose the columns myself", first: "Choose the columns myself", group: "Make the groups myself", checks: "Use fixed rules only", conflicts: "Use fixed rules only" };
const PLACE: Partial<Record<Nearest, string>> = { variables: "Variables", checks: "Checks", combine_datasets: "Clean and transform", analysis: "Statistical Laboratory" };
/** Whether the panel sits beside the data. Below this width it covers it. */
const beside = () => window.matchMedia("(min-width: 1024px)").matches;

export function PreparePanel(p: {
  open: boolean; onClose: () => void; studyId: string; datasetId: string; versionId: string; ops: Operation[]; dataset: Dataset; freePlan: boolean; found: Finding[];
  skips: SkipRule[]; rules: CheckRule[]; onRules: (r: CheckRule[]) => void; protocol: ProtocolVarsProp | null; plan: PlanProp | null;
  onAdd: (ops: Operation[], firstColumn: string) => void; onShowColumn: (name: string) => void; onShowRows: (label: string, rows: number[]) => void; onGo: (to: Exclude<Nearest, "none">) => void;
  /** Requests other steps suggested for Prepare: Use puts one in the box, and the person presses Prepare themselves. */
  suggestions?: Suggestion[]; onSuggestion?: (s: Suggestion, status: "opened" | "dismissed") => void;
}) {
  const { dataset } = p;
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<{ task: TaskId; fill: string; column?: string; free?: boolean } | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ at: "start" });
  const [answersOf, setAnswersOf] = useState<string[]>([]);
  const [replies, setReplies] = useState<Sendable["replies"]>([]);
  const [other, setOther] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null), body = useRef<HTMLDivElement>(null);

  const isOpen = p.open;
  // The button just pressed is gone when the panel moves on, so focus goes to the title: Esc and the reading order keep working.
  useEffect(() => { body.current?.scrollTo({ top: 0 }); if (isOpen) title.current?.focus({ preventScroll: true }); }, [isOpen, screen.at]);

  const task = chosen && stillTask(text, chosen.fill) ? chosen.task : null;
  const byRules = task && BY_RULES.has(task) ? task : task === null ? rulesTask(text, dataset) : null;
  const free = !!byRules || (!!task && !!chosen?.free);
  const close = () => { p.onClose(); document.getElementById(BUTTON)?.focus(); };
  const away = () => { if (!beside()) p.onClose(); };
  const choose = (t: TaskId, fill: string, column?: string, isFree?: boolean) => { setChosen({ task: t, fill, column, free: isFree }); setText(fill); setError(null); };
  const restart = () => { setScreen({ at: "start" }); setAnswersOf([]); setReplies([]); setSent(null); setError(null); setOther(""); };
  const item = (draft: Draft, ai: boolean): Item => ({ id: crypto.randomUUID(), draft, ai });

  /** The category a grouping request is about, when it is clear. */
  const categoryNamed = () => {
    const ok = (n: string | undefined) => { const c = describeColumns(dataset).find((x) => x.name === n); return c?.kind === "category" && canSendAnswers(c) ? c.name : null; };
    return ok(chosen?.column) ?? columnsNamed(text, dataset).map(ok).find(Boolean) ?? null;
  };
  const askToSend = (column: string) => setScreen({ at: "answers", columns: [column], why: "" });

  function start() {
    setError(null);
    if (byRules === "eyes") { setScreen({ ...WORK, eyes: eyesAsked(text, eyePairs(dataset)) }); return; }
    if (byRules === "protocol") { setScreen({ ...WORK, protocol: true }); return; }
    if (byRules === "ready") { setScreen({ ...WORK, ready: true }); return; }
    if (byRules === "codes") { setScreen({ ...WORK, codes: true }); return; }
    if (free) { myself(); return; }
    if (task === "group") { const c = categoryNamed(); if (c) askToSend(c); else setScreen({ at: "column" }); return; }
    void ask([], []);
  }

  /** The same step without AI: the person ticks the columns or makes the groups, and fixed rules suggest the checks. */
  function myself(column?: string) {
    setError(null); setSent(null);
    const taken = dataset.variables.map((v) => v.name), info = new Map(describeColumns(dataset).map((c) => [c.name, c])), named = columnsNamed(text, dataset).sort((a, b) => info.get(a)!.index - info.get(b)!.index);
    const one = (draft: Draft) => setScreen({ ...WORK, items: [item(draft, false)] });
    if (task === "any" || task === "composite" || task === "count") {
      const name = { any: "any_condition", composite: "composite_outcome", count: "number_of_conditions" }[task];
      one({ kind: task, name: freeName(name, taken), label: "", parts: named.filter((n) => info.get(n)?.kind === "yesno").map((c) => ({ column: c })), blank: null });
    } else if (task === "first") one({ kind: "first", name: freeName("merged", taken), label: "", columns: named });
    else if (task === "group") {
      const c = column ?? categoryNamed();
      if (c) one({ kind: "group", name: freeName(`${c}_group`, taken), label: "", source: c, groups: [], ordered: info.get(c)!.variable.measure === "ordinal" }); else setScreen({ at: "column" });
    } else if (task === "checks" || task === "conflicts") setScreen({ ...WORK, checks: ruleChecks(dataset, p.skips, p.rules).filter((r) => !r.error).map((r) => r.rule) });
  }

  async function ask(send: string[], said: Sendable["replies"]) {
    setBusy(true); setError(null);
    const r: PrepareResponse = await prepareWithAi(p.studyId, p.datasetId, p.versionId, p.ops, { request: text.trim(), task, answersOf: send, replies: said }, crypto.randomUUID())
      .catch(() => ({ ok: false as const, error: "The request did not get through. Check your connection and try again." }));
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setAnswersOf(send); setReplies(said); setOther("");
    setSent((s) => ({ text: r.sent, private: r.private, more: r.more, credits: (s?.credits ?? 0) + r.credits }));
    const x = r.plan;
    if (x.kind === "question") setScreen({ at: "question", question: x.question, choices: x.choices });
    else if (x.kind === "answers") setScreen({ at: "answers", columns: x.columns, why: x.why });
    else if (x.kind === "no") setScreen({ at: "no", message: x.message, nearest: x.nearest });
    else {
      const checking = task === "checks" || task === "conflicts";
      const own = checking ? ruleChecks(dataset, p.skips, p.rules).filter((c) => !c.error).map((c) => c.rule) : [], seen = new Set(own.map((c) => c.expr.replace(/\s+/g, "")));
      const checks = [...own, ...x.checks.filter((c) => !seen.has(c.expr.replace(/\s+/g, "")))];
      setScreen({ ...WORK, ai: true, items: x.drafts.map((d) => item(d, true)), eyes: x.eyes.length ? { pairs: x.eyes, results: eyesAsked(text, x.eyes).results } : null, checks: checks.length ? checks : null, left: x.left });
    }
  }
  const reply = (answer: string) => { if (screen.at === "question" && answer.trim()) void ask(answersOf, [...replies, { question: screen.question, answer: answer.trim().slice(0, 300) }].slice(-3)); };

  // Each step is counted on the data with the steps above it that are still open, so a later one can use an earlier one's column.
  const items = screen.at === "work" ? screen.items : null;
  const results = useMemo(() => {
    const out = new Map<string, { result: BuildResult; waits: boolean }>(), have = new Set(dataset.variables.map((v) => v.name));
    let cur = dataset;
    for (const it of items ?? []) {
      if (it.added?.every((n) => have.has(n))) { out.set(it.id, { result: { ok: false, error: "" }, waits: false }); continue; }
      const result = build(cur, it.draft);
      out.set(it.id, { result, waits: result.ok && result.built.reads.some((n) => !have.has(n)) });
      if (result.ok) cur = withBuilt(cur, result.built);
    }
    return out;
  }, [items, dataset]);
  const patch = (id: string, f: (i: Item) => Item | null) => setScreen((s) => (s.at === "work" ? { ...s, items: s.items.flatMap((i) => (i.id === id ? f(i) ?? [] : [i])) } : s));
  const go = (to: Exclude<Nearest, "none">) => { p.onGo(to); away(); };
  const showRows = (label: string, rows: number[]) => { p.onShowRows(label, rows); away(); };
  // Each step keeps the request it answered, for the analysis log and the methods text.
  const add = (ops: Operation[], name: string) => {
    const asked = text.replace(/\s+/g, " ").trim(), note = asked ? `Asked in Prepare${screen.at === "work" && screen.ai ? " with AI" : ""}: "${asked.slice(0, 250)}"` : "";
    p.onAdd(note ? ops.map((o) => (o.note ? o : { ...o, note })) : ops, name);
  };

  const categories = screen.at === "column" ? describeColumns(dataset).filter((c) => c.kind === "category" && canSendAnswers(c)) : [];
  const info = new Map(describeColumns(dataset).map((c) => [c.name, c]));
  const nothing = screen.at === "work" && !screen.items.length && !screen.eyes && !screen.checks && !screen.protocol && !screen.ready && !screen.codes;
  /** A step that makes a planned analysis ready: the request goes in the box, and the person presses Prepare. */
  const fix = (f: Fix) => {
    restart();
    if (f.task === "protocol") { choose("protocol", fillFor("protocol", dataset)); setScreen({ ...WORK, protocol: true }); return; }
    setChosen(null); setText(f.fill);
  };
  // With answers already agreed to, so the request holds both and the list shown is all of it.
  const toSend = screen.at === "answers" ? answersText(dataset, [...answersOf, ...screen.columns]) : null;
  const mine = task ? MYSELF[task] : undefined;
  const ready = text.trim().length >= 3;

  return (
    <aside id="prepare-panel" aria-label="Prepare with AI" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className={`${p.open ? "flex" : "hidden"} fixed inset-0 z-50 flex-col bg-surface sm:left-auto sm:w-[420px] sm:border-l sm:border-line sm:shadow-raised lg:sticky lg:inset-auto lg:top-4 lg:z-auto lg:max-h-[calc(100dvh-2rem)] lg:w-auto lg:self-start lg:rounded-card lg:border lg:shadow-card`}>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h2 ref={title} tabIndex={-1} className="type-card flex-1 outline-none">Prepare with AI</h2>
        <button type="button" onClick={close} aria-label="Close" className="rounded-control p-2 text-ink-soft hover:bg-hover"><X className="h-4 w-4" /></button>
      </div>
      <div ref={body} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
        {screen.at === "start" ? (
          <>
            <div className="space-y-2">
              <label className="type-label block">What do you want to do with your data?
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={MAX_REQUEST} disabled={busy} placeholder="Yes or no: cataract in either eye" className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm font-normal" /></label>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {free ? <Button size="sm" disabled={!ready} onClick={start}>Prepare</Button>
                  : p.freePlan && mine ? <><Button size="sm" disabled={busy} onClick={() => myself()}>{mine}</Button><AiButton size="md" label="Prepare" busyLabel="Preparing..." busy={busy} disabled={!ready} onClick={start} /></>
                  : <><AiButton tone="primary" size="md" label="Prepare" busyLabel="Preparing..." busy={busy} disabled={!ready} onClick={start} />{mine && <button type="button" disabled={busy} onClick={() => myself()} className="text-sm text-primary hover:underline disabled:opacity-50">{mine}</button>}</>}
              </div>
              {ready && <p className="type-caption">{free ? "No AI credits." : mine ? "Prepare uses AI credits. Doing it yourself does not." : "Uses AI credits."}</p>}
              <AiError message={error} />
            </div>
            <SuggestionList items={p.suggestions ?? []} openLabel="Use" onOpen={(x) => { if (x.request) { restart(); setChosen(null); setText(x.request); } p.onSuggestion?.(x, "opened"); }} onDismiss={(x) => p.onSuggestion?.(x, "dismissed")} />
            {p.found.length > 0 && (
              <section className="space-y-1"><h3 className="type-eyebrow">Found in your data</h3>
                <ul className="divide-y divide-line rounded-control border border-line">{p.found.map((f) => (
                  <li key={f.id}><button type="button" disabled={busy} onClick={() => choose(f.task, f.fill, f.column, f.free)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-hover"><span className="min-w-0 flex-1">{f.text}</span><ChevronRight className="mt-0.5 h-4 w-4 flex-none text-ink-muted" aria-hidden="true" /></button></li>
                ))}</ul>
              </section>
            )}
            <Tasks busy={busy} onPick={(t) => choose(t, fillFor(t, dataset, p.protocol?.vars, undefined, p.protocol?.definitions))} />
            <Hint>
              <p>Say what you need in your own words, or pick a task and change the text. You see the result and its counts first, and add only what you want.</p>
              <p>A step you add joins your unsaved steps. Undo removes it, and Save version keeps it. Your existing columns stay as they are.</p>
            </Hint>
          </>
        ) : (
          <div className="flex items-start gap-2 rounded-control bg-canvas px-3 py-2 text-sm text-ink"><p className="min-w-0 flex-1 break-words">{text}</p><button type="button" disabled={busy} onClick={restart} className="flex-none text-xs text-primary hover:underline disabled:opacity-50">Change</button></div>
        )}

        <div aria-live="polite" className="space-y-4 empty:hidden">
          {screen.at === "column" && (
            categories.length ? (
              <div className="space-y-2">
                <label className="type-label block">Which column?
                  <select value={group ?? ""} onChange={(e) => setGroup(e.target.value || null)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm"><option value="">Choose…</option>{categories.map((c) => <option key={c.name} value={c.name}>{c.label} ({c.distinct} answers)</option>)}</select></label>
                <div className="flex flex-wrap gap-2"><Button size="sm" disabled={!group} onClick={() => askToSend(group!)}>Group with AI</Button><Button size="sm" variant="secondary" disabled={!group} onClick={() => myself(group!)}>Make the groups myself</Button></div>
              </div>
            ) : <p className="text-sm text-ink">This dataset has no column with categories to group.</p>
          )}
          {screen.at === "question" && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">{screen.question}</p>
              {screen.choices.map((c) => <button key={c} type="button" disabled={busy} onClick={() => reply(c)} className="block w-full rounded-control border border-line-strong px-3 py-2 text-left text-sm text-ink hover:border-primary disabled:opacity-50">{c}</button>)}
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); reply(other); }}><input value={other} onChange={(e) => setOther(e.target.value)} maxLength={300} placeholder="Something else" aria-label="Another answer" className="min-w-0 flex-1 rounded-control border border-line-strong px-3 py-1.5 text-sm" /><AiButton type="submit" size="md" label="Answer" busyLabel="Preparing..." busy={busy} disabled={!other.trim()} /></form>
            </div>
          )}
          {screen.at === "answers" && (
            <div className="space-y-3">
              <p className="text-sm text-ink">AI needs the answers used in {toSend!.columns.length > 3 ? `${toSend!.columns.length} columns` : toSend!.columns.map((n) => info.get(n)?.label ?? n).join(", ")}. {screen.why}</p>
              <div className="rounded-control border border-line"><p className="border-b border-line px-3 py-1.5 text-xs font-medium text-ink">This will be sent, with how many rows have each:</p>
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-xs text-ink">{toSend!.text}</pre></div>
              {toSend!.left.length > 0 && <Warn>Not enough room in one request for {toSend!.left.join(", ")}. {toSend!.left.length === 1 ? "It is" : "They are"} left out.</Warn>}
              <div className="flex flex-wrap gap-2"><AiButton tone="primary" size="md" label="Send and prepare" busyLabel="Preparing..." busy={busy} onClick={() => void ask(toSend!.columns, replies)} />
                {task === "group" ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => myself(screen.columns[0])}>Make the groups myself</Button> : <Button size="sm" variant="secondary" disabled={busy} onClick={restart}>Do not send</Button>}</div>
            </div>
          )}
          {screen.at === "no" && (
            <div className="space-y-2"><p className="text-sm text-ink">{screen.message}</p>
              {screen.nearest !== "none" && <Button size="sm" variant="secondary" onClick={() => go(screen.nearest as Exclude<Nearest, "none">)}>Open {PLACE[screen.nearest] ?? OP_LABEL[screen.nearest as Operation["op"]]}</Button>}</div>
          )}
          {screen.at !== "start" && <AiError message={error} />}
          {screen.at === "work" && (
            <>
              {screen.items.map((it) => { const r = results.get(it.id)!; return (
                <StepCard key={it.id} item={it} result={r.result} waits={r.waits} dataset={dataset} onChange={(draft) => patch(it.id, (i) => ({ ...i, draft }))} onLeave={() => patch(it.id, () => null)}
                  onAdd={(b) => { patch(it.id, (i) => ({ ...i, added: b.names })); add([b.op], b.names[0]); }} onShowRows={showRows} onShowColumn={(n) => { p.onShowColumn(n); away(); }} />
              ); })}
              {screen.eyes && <EyesCard start={screen.eyes} dataset={dataset} onGo={go} onAdd={(ops, name) => { add(ops, name); setScreen({ ...screen, eyes: null, items: [...screen.items, ...ops.flatMap((o) => (o.op === "compute" ? [{ ...item({ kind: "formula", name: o.name, label: o.label ?? "", expr: o.expr, valueLabels: o.valueLabels }, false), added: [o.name] }] : []))] }); }} />}
              {screen.checks && <ChecksCard studyId={p.studyId} datasetId={p.datasetId} dataset={dataset} proposed={screen.checks} ai={screen.ai} rules={p.rules} onRules={p.onRules} onShowRows={showRows} onGo={go} />}
              {screen.protocol && <ProtocolCard dataset={dataset} protocol={p.protocol} onGo={go} />}
              {screen.ready && <ReadyCard dataset={dataset} planned={p.plan?.items ?? []} objectives={p.plan?.objectives ?? []} roles={p.plan?.roles ?? null} protocol={p.protocol} onFix={fix} onGo={go} />}
              {screen.codes && <CodesCard studyId={p.studyId} dataset={dataset} onAdd={add} onGo={go} />}
              {nothing && <p className="text-sm text-ink">Nothing is left to add.</p>}
              {screen.left.length > 0 && <Warn>{screen.left.length === 1 ? "One part of the plan was left out" : `${screen.left.length} parts of the plan were left out`}: {screen.left.join(" ")}</Warn>}
            </>
          )}
          {sent && screen.at !== "start" && (
            <details className="text-xs text-ink-muted"><summary className="cursor-pointer">What was sent to AI, {creditsText(sent.credits ?? 0)}</summary>
              {(sent.private > 0 || sent.more > 0) && <p className="mt-1">{[sent.private > 0 && `${sent.private} private column${sent.private === 1 ? " was" : "s were"} left out.`, sent.more > 0 && `${sent.more} more column${sent.more === 1 ? " was" : "s were"} left out to keep the request small. Name a column to include it.`].filter(Boolean).join(" ")}</p>}
              <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-canvas p-2 text-ink">{sent.text}</pre></details>
          )}
        </div>
      </div>
    </aside>
  );
}

/** Every task, one group open at a time, behind a link so the panel starts small. */
function Tasks({ busy, onPick }: { busy: boolean; onPick: (t: TaskId) => void }) {
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState<string>(TASK_GROUPS[0].id);
  if (!shown) return <button type="button" onClick={() => setShown(true)} className="text-sm text-primary hover:underline">Browse all tasks</button>;
  return (
    <section aria-label="All tasks" className="divide-y divide-line rounded-control border border-line">
      {TASK_GROUPS.map((g) => (
        <div key={g.id}>
          <button type="button" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? "" : g.id)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-ink">{g.label}<ChevronRight className={`h-4 w-4 text-ink-muted ${open === g.id ? "rotate-90" : ""}`} aria-hidden="true" /></button>
          {open === g.id && <ul className="pb-2">{g.tasks.map((t) => <li key={t.id}><button type="button" disabled={busy} onClick={() => onPick(t.id)} className="w-full px-3 py-1.5 text-left text-sm text-ink-soft hover:bg-hover hover:text-primary">{t.label}</button></li>)}</ul>}
        </div>
      ))}
    </section>
  );
}
