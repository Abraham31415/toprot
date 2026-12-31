"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, BadgeCheck, BookMarked, Copy, FileText, Info } from "lucide-react";
import { AiButton, AiLabel } from "@/components/ai";
import { saveWorksToStudy } from "@/app/literature/actions";
import type { PaperRecord, VerifiedSource } from "@/lib/assistant/answer";
import { STOP_NOTICE, type AssistantAnswerMessage } from "@/lib/assistant/types";
import { getTask } from "@/lib/assistant/tasks";


function href(s: VerifiedSource, studyId: string | null): string | null {
  switch (s.type) {
    case "paper": return s.link ?? null;
    case "pdf": return `/library/${s.id}${s.page ? `?page=${s.page}` : ""}`;
    case "reference": return studyId ? `/studies/${studyId}/references` : null;
    case "manuscript": return studyId ? `/studies/${studyId}/writing/${s.id}` : null;
    case "protocol": return studyId ? `/studies/${studyId}/protocol` : null;
  }
}

function Source({ s, studyId }: { s: VerifiedSource; studyId: string | null }) {
  const link = href(s, studyId);
  const Icon = s.type === "reference" ? BookMarked : FileText;
  return (
    <li className="rounded-md border border-line bg-white p-2 text-xs">
      <p className="flex items-start gap-x-2 font-medium text-navy">
        {s.status === "verified" ? <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy/60" aria-label="Quote verified" /> : <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy/60" aria-hidden="true" />}
        <span>{s.label}</span>
        {link && (s.type === "paper" ? <a href={link} target="_blank" rel="noopener noreferrer" className="font-normal text-cobalt underline">Open</a> : <Link href={link} className="font-normal text-cobalt underline">Open</Link>)}
      </p>
      {s.quote && <blockquote className="mt-1 italic text-navy/85"><span className="not-italic font-semibold text-navy">{s.type === "paper" ? "From the abstract: " : "Verified in your document: "}</span>&ldquo;{s.quote}&rdquo;</blockquote>}
      {!s.quote && s.status === "cited" && <p className="mt-0.5 text-navy/60">Exists in your project. No quotation was verified.</p>}
      {s.note && <p className="mt-0.5 text-amber-900">{s.note}</p>}
    </li>
  );
}

/** Saves the papers an answer cites to the project. Each is fetched again from its database first, and ones already saved are skipped. */
function SavePapers({ papers, studyId, studies }: { papers: PaperRecord[]; studyId: string | null; studies: { id: string; title: string }[] }) {
  const [target, setTarget] = useState(studyId ?? (studies.length === 1 ? studies[0].id : ""));
  const [evidence, setEvidence] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  async function save() {
    setBusy(true); setDone(null);
    const r = await saveWorksToStudy(target, papers, { evidence }).catch(() => null);
    setBusy(false);
    if (!r) { setDone({ ok: false, text: "Could not reach the server. Try again." }); return; }
    if (r.error) { setDone({ ok: false, text: r.error }); return; }
    setDone({ ok: !r.failed.length, text: [`${r.saved} saved`, r.skipped.length ? `${r.skipped.length} already in the project` : "", r.failed.length ? `${r.failed.length} could not be saved` : "", r.addedToEvidence ? `${r.addedToEvidence} added to the evidence table` : ""].filter(Boolean).join(", ") + "." });
  }
  return (
    <section aria-label="Save the papers" className="flex flex-wrap items-end gap-x-4 gap-y-2 rounded-md bg-paper p-3 text-sm text-navy">
      <label className="block w-full text-xs font-medium text-navy sm:w-auto">Project
        <select value={target} onChange={(e) => { setTarget(e.target.value); setDone(null); }} className="mt-1 block w-full max-w-xs rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm font-normal text-navy">
          <option value="" disabled>Choose a project</option>
          {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy || !target} onClick={() => void save()} className="min-h-9 rounded-md bg-cobalt px-3 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-60">{busy ? "Saving..." : `Save ${papers.length} ${papers.length === 1 ? "paper" : "papers"} `}</button>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={evidence} onChange={(e) => setEvidence(e.target.checked)} /> Also add to the evidence table</label>
      {done && <p role={done.ok ? "status" : "alert"} className={`w-full text-xs ${done.ok ? "text-navy/75" : "text-red-700"}`}>{done.text}</p>}
    </section>
  );
}

/** Tasks that answer only from what is already saved, so a search for new papers may help. */
const FROM_SAVED = new Set(["ask_papers", "explain_with_citations", "literature_summary", "evidence_extraction"]);

export function AnswerCard({ m, studyId, studies = [], onSearch, onAsk }: { m: AssistantAnswerMessage; studyId: string | null; studies?: { id: string; title: string }[]; onSearch?: () => void; onAsk?: (question: string) => void }) {
  const [copied, setCopied] = useState<number | null>(null);
  const copy = async (text: string, i: number) => { try { await navigator.clipboard.writeText(text); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* clipboard unavailable */ } };
  const a = m.answer;
  const notice = STOP_NOTICE[m.stop];
  const papers = [...new Map(a.blocks.flatMap((b) => b.sources).filter((s) => s.record).map((s) => [s.id, s.record!])).values()];
  const literature = m.task === "ask_literature";
  const abstractsOnly = papers.length > 0 && !a.blocks.some((b) => b.sources.some((s) => s.type === "pdf"));
  return (
    <article className="rounded-md border border-line bg-white" aria-label="AI answer">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-xs">
        <AiLabel />
        <span className="text-navy/60">{getTask(m.task)?.label ?? "Assistant"}{m.tier === "deep" ? " · Deep" : ""}{literature && abstractsOnly ? " · Abstracts only" : ""}{m.chargedCredits ? ` · ${m.chargedCredits.toFixed(m.chargedCredits < 10 ? 1 : 0)} credits` : ""}</span>
      </header>
      <div className="space-y-3 p-3">
        {a.summary && <p className="text-sm font-medium text-navy">{a.summary}</p>}
        {a.blocks.map((b, i) => (
          <section key={i} className="rounded-md border border-line p-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-navy">{b.heading ?? (b.kind === "rewrite" ? "Suggested rewrite" : b.kind === "question" ? "Question to consider" : b.kind === "plan" ? "Plan" : b.kind === "suggestion" ? "Suggestion" : "Analysis")}</h3>
              <button type="button" onClick={() => copy(b.text, i)} className="inline-flex shrink-0 items-center gap-1 rounded border border-navy/25 px-2 py-0.5 text-xs text-navy hover:border-cobalt" aria-label="Copy this text"><Copy className="h-3 w-3" aria-hidden="true" /> {copied === i ? "Copied" : "Copy"}</button>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm text-navy/90">{b.text}</p>
            {b.sources.length > 0 ? (
              <ul className="mt-2 space-y-1.5" aria-label="Sources">{b.sources.map((s, j) => <Source key={j} s={s} studyId={studyId} />)}</ul>
            ) : (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-navy/55"><Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> AI reasoning, not tied to a document in your project. Check it yourself.</p>
            )}
          </section>
        ))}
        {a.suggestedSearches.length > 0 && (
          <section aria-label="Suggested searches" className="rounded-md bg-paper p-3 text-xs text-navy">
            <p className="font-semibold">{literature ? "Ask next" : "Suggested literature searches (not citations)"}</p>
            <ul className="mt-1 flex flex-wrap gap-1.5">{a.suggestedSearches.map((q) => (literature && onAsk
              ? <li key={q}><button type="button" onClick={() => onAsk(q)} className="rounded-full border border-cobalt/40 bg-white px-2.5 py-1 text-left text-cobalt-dark hover:bg-soft">{q}</button></li>
              : <li key={q} className="rounded-full border border-navy/20 bg-white px-2.5 py-0.5">{q}</li>))}</ul>
            {!literature && <p className="mt-1.5 text-navy/65">Run these in the <Link className="text-cobalt underline" href="/literature">Literature Explorer</Link> to find real papers.</p>}
          </section>
        )}
        {onSearch && FROM_SAVED.has(m.task) && (a.suggestedSearches.length > 0 || !a.blocks.length) && <AiButton label="Ask the literature instead" size="sm" onClick={onSearch} />}
        {papers.length > 0 && studies.length > 0 && <SavePapers papers={papers} studyId={studyId} studies={studies} />}
        {(a.caveats.length > 0 || notice) && (
          <ul className="space-y-1" aria-label="Caveats">
            {a.caveats.map((c, i) => <li key={i} className="flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {c}</li>)}
          </ul>
        )}
        {!!a.droppedBlocks && a.blocks.length > 0 && (
          <p role="note" className="rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-900">Left out {a.droppedBlocks} {a.droppedBlocks === 1 ? "statement" : "statements"} that could not be confirmed in the papers.</p>
        )}
        {(a.removedSources > 0 || a.redactedCitations.length > 0) && (
          <p role="note" className="rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
            {a.redactedCitations.length > 0 && <>Removed {a.redactedCitations.length} citation-like reference{a.redactedCitations.length === 1 ? "" : "s"} that {a.redactedCitations.length === 1 ? "is" : "are"} not in your saved references ({a.redactedCitations.slice(0, 3).join("; ")}{a.redactedCitations.length > 3 ? "; ..." : ""}). </>}
            {a.removedSources > 0 && <>Removed {a.removedSources} source{a.removedSources === 1 ? "" : "s"} the assistant named but never read.</>}
          </p>
        )}
        <details className="text-xs text-navy/65">
          <summary className="cursor-pointer">How this was produced</summary>
          <ul className="mt-1 list-disc pl-4">
            {m.routeReasons.map((r, i) => <li key={i}>{r}</li>)}
            <li>{m.iterations} model pass{m.iterations === 1 ? "" : "es"} and {m.toolCalls} read{m.toolCalls === 1 ? "" : "s"}{literature ? "" : " of your project"}.</li>
          </ul>
        </details>
      </div>
    </article>
  );
}
