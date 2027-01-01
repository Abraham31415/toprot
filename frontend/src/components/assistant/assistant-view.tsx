"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { AiButton, AiError, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import { deleteThread, getThread, listThreads, type ProjectOptions } from "@/app/assistant/actions";
import { QUESTION_CREDITS, type LiteratureState } from "@/lib/assistant/free-question";
import { streamAsk } from "@/lib/assistant/progress";
import { getTask, PROJECT_TASKS, TASK_EXAMPLES, type TaskId } from "@/lib/assistant/tasks";
import type { AssistantMessage, ThreadSummary } from "@/lib/assistant/types";
import { AnswerCard } from "./answer-card";

const field = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";

/** What a question to the literature costs this account, or why it cannot ask one. */
function LiteratureCost({ access }: { access: LiteratureState }) {
  const usual = `${QUESTION_CREDITS.from} to ${QUESTION_CREDITS.to}`, plans = <Link href="/pricing" className="font-medium text-cobalt-dark underline">See plans</Link>;
  if (access === "plan") return <span>Usually {usual} credits.</span>;
  if (access === "free") return <span><strong className="font-semibold text-navy">You have one free question.</strong> It uses your free credits, usually {usual}.</span>;
  if (access === "used") return <span>You have used your free question. {plans}</span>;
  if (access === "low") return <span>Your free question needs {QUESTION_CREDITS.to} credits, and you have fewer left. {plans}</span>;
  return <span>Usually {usual} credits. Paid plans.</span>;
}

type Props = {
  initialThreads: ThreadSummary[]; options: ProjectOptions;
  /** Whether this account may ask the literature: on its plan, or with its one free question. */
  literature?: LiteratureState;
  /** A question brought from the public page. It waits in the box until the person sends it. */
  initialQuestion?: string;
};

export function AssistantView({ initialThreads, options, literature: access = "unknown", initialQuestion = "" }: Props) {
  const [threads, setThreads] = useState(initialThreads);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [task, setTask] = useState<TaskId>("protocol_review");
  const [studyId, setStudyId] = useState<string>(options.studies[0]?.id ?? "");
  const [manuscriptId, setManuscriptId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<AiMode>("standard");
  const [showPast, setShowPast] = useState(false);
  const [text, setText] = useState("");
  // Ask the literature has its own box, so a question for the databases is never mixed up with a request about the project.
  const [question, setQuestion] = useState(initialQuestion);
  const [litAccess, setLitAccess] = useState(access);
  const [litStudy, setLitStudy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [steps, setSteps] = useState<string[]>([]);
  /** The kind of request being answered, so only the button that was tapped shows as working. */
  const [asking, setAsking] = useState<TaskId | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const t = getTask(task)!;
  const msOptions = options.manuscripts.filter((m) => m.study_id === studyId);
  const pdfOptions = options.pdfs.filter((p) => !studyId || p.study_ids.includes(studyId) || !p.study_ids.length);
  const needsPdfs = t.tools.includes("search_pdfs");

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages.length, pending]);
  // A new study clears the manuscript (unless it belongs to that study) and the chosen documents. Adjusted while rendering.
  const [contextStudy, setContextStudy] = useState(studyId);
  if (contextStudy !== studyId) {
    setContextStudy(studyId);
    setManuscriptId((m) => (msOptions.some((x) => x.id === m) ? m : ""));
    setPicked(new Set());
  }

  const openThread = (id: string) => start(async () => {
    setError(null);
    const r = await getThread(id);
    if ("error" in r) { setError(r.error); return; }
    setThreadId(id); setMessages(r.messages); setShowPast(false);
    const th = threads.find((x) => x.id === id);
    if (th?.studyId) setStudyId(th.studyId);
    setLitStudy(th?.studyId ?? "");
  });
  // Starts afresh: clears the conversation and the request, then takes the person to the request box (on a phone it is below the
  // list), so the tap always visibly does something, even when no earlier conversation was open.
  const newThread = (focus = true) => {
    setThreadId(null); setMessages([]); setError(null); setSteps([]); setText(""); setQuestion("");
    if (!focus) return;
    const box = textRef.current;
    if (box) { box.focus({ preventScroll: true }); box.scrollIntoView({ behavior: "smooth", block: "center" }); }
  };
  const removeThread = (id: string) => {
    if (!window.confirm("Delete this conversation? This cannot be undone.")) return;
    start(async () => { const r = await deleteThread(id); if (r.error) { setError(r.error); return; } setThreads((l) => l.filter((x) => x.id !== id)); if (threadId === id) newThread(false); });
  };

  const send = (asked = text, as: TaskId = task, about = studyId, fresh = false) => start(async () => {
    setError(null);
    const q = asked.trim();
    const literature = as === "ask_literature";
    // A question from the literature box follows on from a conversation about the literature, and starts a new one otherwise.
    const thread = fresh ? null : threadId;
    if (!q) return;
    const optimistic: AssistantMessage = { id: null, role: "user", task: as, text: q, createdAt: new Date().toISOString() };
    setAsking(as);
    if (fresh) setThreadId(null);
    setMessages((m) => [...(fresh ? [] : m), optimistic]);
    setSteps([]);
    // Streamed through the route handler, so each step shows as it happens; the answer arrives once, verified, at the end.
    const r = await streamAsk(
      { threadId: thread, studyId: about || null, task: as, message: q, manuscriptId: literature ? null : manuscriptId || null, documentIds: literature ? [] : [...picked], thorough: mode === "deep" && !literature, idempotencyKey: crypto.randomUUID() },
      (label) => setSteps((s) => (s.at(-1) === label ? s : [...s, label].slice(-5))),
    );
    if ("error" in r) { setError(r.error); setMessages((m) => m.filter((x) => x !== optimistic)); return; }
    if (literature) { setQuestion(""); setLitAccess((a) => (a === "free" ? "used" : a)); } else setText("");
    setMessages((m) => [...m, r.message]);
    if (!thread && r.threadId) { setThreadId(r.threadId); setThreads(await listThreads()); }
  });

  const inLiterature = messages.length > 0 && messages.every((m) => m.task === "ask_literature");
  const askLiterature = () => send(question, "ask_literature", litStudy, !inLiterature);
  const literatureBox = (
    <form aria-labelledby="lit-title" onSubmit={(e) => { e.preventDefault(); if (question.trim() && !pending) askLiterature(); }} className="rounded-md border border-cobalt/40 bg-white p-4">
      <h2 id="lit-title" className="text-sm font-semibold text-navy">Ask the literature</h2>
      <p className="mt-0.5 text-xs text-navy/65">{getTask("ask_literature")!.description}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="as-question" className="sr-only">Your question for the literature</label>
        <input id="as-question" autoFocus={!!initialQuestion} type="search" enterKeyHint="search" className={`${field} sm:flex-1`} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={inLiterature ? "Ask a follow-up question" : getTask("ask_literature")!.placeholder} />
        <AiButton type="submit" label="Search and answer" busyLabel="Searching..." busy={pending && asking === "ask_literature"} tone="primary" size="md" disabled={pending || !question.trim()} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-navy/65">
        {options.studies.length > 0 && (
          <label className="flex min-w-0 items-center gap-2">Also read my papers in
            <select value={litStudy} onChange={(e) => setLitStudy(e.target.value)} className="min-w-0 max-w-[12rem] rounded border border-navy/25 bg-white px-2 py-1 text-xs text-navy">
              <option value="">no project</option>
              {options.studies.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </label>
        )}
        <LiteratureCost access={litAccess} />
      </div>
      {messages.length === 0 && !question && (
        <div className="mt-3 flex flex-wrap gap-2">
          {TASK_EXAMPLES.ask_literature.map((ex) => <button key={ex} type="button" onClick={() => setQuestion(ex)} className="rounded-full border border-cobalt/40 bg-white px-3 py-1 text-left text-xs text-cobalt-dark hover:bg-soft">{ex}</button>)}
        </div>
      )}
      {asking === "ask_literature" && <AiError message={error} className="mt-2" />}
    </form>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside aria-label="Conversations" className="min-w-0">
        <button type="button" onClick={() => newThread()} disabled={pending} aria-pressed={threadId === null}
          className={`mb-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium text-navy hover:border-cobalt disabled:opacity-50 ${threadId === null ? "border-cobalt bg-soft" : "border-navy/25 bg-white"}`}>
          <Plus className="h-4 w-4" aria-hidden="true" /> New conversation
        </button>
        {threads.length > 0 && (
          <button type="button" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast} aria-controls="past-chats"
            className="mb-2 flex w-full items-center justify-between rounded-md border border-line bg-white px-3 py-2 text-sm text-navy lg:hidden">
            <span>Past conversations ({threads.length})</span>
            <ChevronDown className={`h-4 w-4 transition-transform ${showPast ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        )}
        <ul id="past-chats" className={`max-h-60 divide-y divide-line overflow-y-auto rounded-md border border-line bg-white lg:block lg:max-h-[32rem] ${threads.length > 0 && !showPast ? "max-lg:hidden" : ""}`}>
          {threads.length === 0 && <li className="p-3 text-xs text-navy/60">No conversations yet.</li>}
          {threads.map((th) => (
            <li key={th.id} className={`flex items-center ${th.id === threadId ? "bg-soft" : ""}`}>
              <button type="button" onClick={() => openThread(th.id)} aria-current={th.id === threadId} className="min-w-0 flex-1 px-3 py-2 text-left text-sm text-navy hover:bg-soft/50"><span className="block truncate">{th.title}</span><span className="block text-xs text-navy/55">{new Date(th.updatedAt).toLocaleDateString()}</span></button>
              <button type="button" onClick={() => removeThread(th.id)} aria-label={`Delete conversation ${th.title}`} className="p-2 text-navy/45 hover:text-red-700"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      </aside>

      <section aria-label="Conversation" className="min-w-0">
        <div className="mb-4">{literatureBox}</div>
        <div className={`space-y-3 ${messages.length ? "min-h-[12rem]" : ""}`} aria-live="polite">
          {messages.length === 0 && (
            <div className="rounded-md border border-line bg-white p-4 text-sm text-navy/70">
              <p className="font-medium text-navy">Get help with your own project</p>
              <p className="mt-1">Pick a task and a project below.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {TASK_EXAMPLES[task].map((ex) => (
                  <button key={ex} type="button" onClick={() => { setText(ex); textRef.current?.focus(); }}
                    className="rounded-full border border-cobalt/40 bg-white px-3 py-1 text-left text-xs text-cobalt-dark hover:bg-soft">{ex}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => m.role === "user"
            ? <div key={i} className="ml-auto max-w-[85%] rounded-md bg-cobalt px-3 py-2 text-sm text-white"><p className="whitespace-pre-wrap">{m.text}</p></div>
            : <AnswerCard key={i} m={m} studyId={(m.task === "ask_literature" ? litStudy : studyId) || null} studies={options.studies} onAsk={(q) => { setQuestion(q); const box = document.getElementById("as-question"); box?.focus({ preventScroll: true }); box?.scrollIntoView({ behavior: "smooth", block: "center" }); }} onSearch={i === messages.length - 1 && !pending ? () => {
                const before = messages[i - 1];
                if (before?.role !== "user") return;
                setLitStudy(studyId);
                send(before.text, "ask_literature", studyId, true);
              } : undefined} />)}
          {pending && (
            <div role="status" aria-live="polite" className="text-sm text-navy/60">
              {steps.length === 0 ? <p>Starting... this can take up to a minute.</p> : (
                <ol className="space-y-0.5">
                  {steps.map((l, i) => <li key={`${i}-${l}`} className={i === steps.length - 1 ? "font-medium text-navy/80" : "text-navy/45"}>{i === steps.length - 1 ? l : l.replace(/\.\.\.$/, "")}</li>)}
                </ol>
              )}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className={`${messages.length ? "mt-4" : "mt-3"} rounded-md border border-line bg-white p-3`}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-navy">Task
              <select className={`${field} mt-1`} value={task} onChange={(e) => setTask(e.target.value as TaskId)}>
                {PROJECT_TASKS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-navy">Project
              <select className={`${field} mt-1`} value={studyId} onChange={(e) => setStudyId(e.target.value)}>
                <option value="">No project{t.needsStudy ? " (this task needs one)" : ""}</option>
                {options.studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
            {(t.needsManuscript || t.tools.includes("get_manuscript")) && (
              <label className="block text-xs font-medium text-navy">Manuscript{t.needsManuscript ? "" : " (optional)"}
                <select className={`${field} mt-1`} value={manuscriptId} onChange={(e) => setManuscriptId(e.target.value)}>
                  <option value="">{msOptions.length ? "Choose a manuscript" : "No manuscripts in this project"}</option>
                  {msOptions.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select>
              </label>
            )}
          </div>
          <p className="mt-1 text-xs text-navy/60">{t.description}</p>

          {needsPdfs && pdfOptions.length > 0 && (
            <fieldset className="mt-2 rounded-md border border-line p-2">
              <legend className="px-1 text-xs font-medium text-navy">PDFs to use (none selected = the PDFs linked to this project)</legend>
              <ul className="max-h-28 space-y-1 overflow-y-auto">
                {pdfOptions.map((p) => (
                  <li key={p.id}><label className="flex items-center gap-2 text-xs text-navy"><input type="checkbox" checked={picked.has(p.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} /> <span className="truncate">{p.title}</span></label></li>
                ))}
              </ul>
            </fieldset>
          )}

          <label htmlFor="as-text" className="mt-2 block text-xs font-medium text-navy">Your request</label>
          <textarea id="as-text" ref={textRef} className={`${field} mt-1`} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.placeholder}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim() && !pending) send(); }} />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <AiModeSwitch value={mode} onChange={setMode} disabled={pending} />
            <AiButton label="Ask" busyLabel="Working..." busy={pending && asking !== "ask_literature"} tone="primary" size="md" className="ml-auto" onClick={() => send()}
              disabled={pending || !text.trim() || (t.needsStudy && !studyId) || (!!t.needsManuscript && !manuscriptId)} />
          </div>
          {asking !== "ask_literature" && <AiError message={error} className="mt-2" />}
        </div>
      </section>
    </div>
  );
}
