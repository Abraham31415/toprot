"use client";

import { useEffect, useState } from "react";
import { Check, Search, Sparkles, X } from "lucide-react";
import { AiButton, AiError, AiLabel } from "@/components/ai";
import { Hint } from "@/components/ds/hint";
import { buildQueryFromQuestion, questionQueryCost, recheckQuestionMesh } from "@/app/literature/question-actions";
import { MAX_KEYWORDS, QUESTION_MAX, type BuiltQuery, type MeshCheck } from "@/lib/literature/question-query";
import { MAX_ADVANCED_QUERY } from "@/lib/literature/pubmed";

// "Start from a question": the researcher writes the question in plain words, AI drafts the concepts, every MeSH heading is checked,
// and the query appears in a box they can edit before searching PubMed (with MeSH) or all databases (free text). Kept folded until
// asked for, so the search screen stays as it was.

export type QuestionRun = { target: "pubmed" | "all"; text: string; question: string; drafted: string };

const input = "w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";
const EXAMPLE = "How common is diabetic retinopathy among adults with type 2 diabetes in Uganda?";

function MeshChip({ m }: { m: MeshCheck }) {
  if (m.status === "found") {
    return <span className="inline-flex items-center gap-1 rounded-full bg-soft px-2 py-0.5 text-xs font-medium text-cobalt-dark"><Check className="h-3 w-3" aria-hidden="true" />{m.heading ?? m.term}<span className="sr-only"> (MeSH heading, checked)</span></span>;
  }
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${m.status === "missing" ? "bg-amber-50 text-amber-900" : "bg-paper text-navy/60"}`}>
      <X className="h-3 w-3" aria-hidden="true" /><span className="line-through">{m.term}</span>
      <span className="sr-only">{m.status === "missing" ? " (not found in MeSH, left out)" : " (not checked, left out)"}</span>
    </span>
  );
}

export function QuestionSearch({ signedIn, onRun, onSignIn, resumeQuestion = null }: { signedIn: boolean | null; onRun: (r: QuestionRun) => void;
  /** Opens the sign-in panel over the page; `then` builds the search once signed in there. */
  onSignIn: (question: string, then: () => void) => void;
  /** The question typed before signing in elsewhere (Google, Microsoft): put back and the search built from it. */
  resumeQuestion?: string | null }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [cost, setCost] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [built, setBuilt] = useState<BuiltQuery | null>(null);
  const [target, setTarget] = useState<"pubmed" | "all">("pubmed");
  const [texts, setTexts] = useState({ pubmed: "", all: "" });
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!open || !signedIn || cost !== null) return;
    let live = true;
    questionQueryCost().then((r) => { if (live) setCost(r.credits); }).catch(() => {});
    return () => { live = false; };
  }, [open, signedIn, cost]);

  const take = (b: BuiltQuery) => { setBuilt(b); setTexts({ pubmed: b.pubmed, all: b.keywords }); };

  useEffect(() => {
    if (!resumeQuestion) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true); setQuestion(resumeQuestion);
    void build(resumeQuestion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeQuestion]);

  async function build(asked: string = question) {
    const q = asked.replace(/\s+/g, " ").trim();
    if (q.length < 10) { setError("Write your research question first."); return; }
    setBusy(true); setError(null);
    try {
      const r = await buildQueryFromQuestion(q, crypto.randomUUID());
      if ("error" in r) setError(r.error); else { take(r.built); setTarget("pubmed"); }
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function checkAgain() {
    if (!built) return;
    setChecking(true);
    try {
      const r = await recheckQuestionMesh(built);
      if (!("error" in r)) {
        // Rebuilt queries replace the boxes only where the researcher has not edited them.
        setTexts((t) => ({ pubmed: t.pubmed === built.pubmed ? r.built.pubmed : t.pubmed, all: t.all === built.keywords ? r.built.keywords : t.all }));
        setBuilt(r.built);
      }
    } finally {
      setChecking(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-cobalt hover:text-cobalt-dark">
        <Sparkles className="h-4 w-4" aria-hidden="true" />Start from a question
      </button>
    );
  }

  const mesh = built?.concepts.flatMap((c) => c.mesh) ?? [];
  const missing = mesh.filter((m) => m.status === "missing").length;
  const unchecked = mesh.filter((m) => m.status === "unchecked").length;
  const text = texts[target];
  const max = target === "pubmed" ? MAX_ADVANCED_QUERY : MAX_KEYWORDS;

  return (
    <section aria-label="Start from a question" className="mt-4 rounded-xl border border-cobalt/30 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <label htmlFor="lit-question" className="text-sm font-medium text-navy">Your research question</label>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="-m-1 rounded p-1 text-navy/50 hover:text-navy"><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      <textarea id="lit-question" rows={3} className={`${input} mt-1`} value={question} maxLength={QUESTION_MAX} placeholder={EXAMPLE}
        onChange={(e) => setQuestion(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {signedIn === false ? (
          <button type="button" onClick={() => onSignIn(question, () => void build(question))} className="text-sm font-medium text-cobalt underline">Sign in to build a search from your question</button>
        ) : (
          <>
            <AiButton label={built ? "Build again" : "Build search"} busyLabel="Building..." busy={busy} size="md" tone={built ? "secondary" : "primary"} onClick={() => void build()} disabled={signedIn === null} />
            {cost !== null && <span className="text-xs text-navy/60">Up to {cost.toLocaleString("en-GB")} credits</span>}
          </>
        )}
        <Hint label="How it works">
          <p>AI breaks your question into its concepts (PICO, PECO and similar) and suggests MeSH headings and the words authors use for each.</p>
          <p>Every MeSH heading is checked against the MeSH vocabulary. One that is not found is left out of the query.</p>
          <p>The query is yours to edit before you search. When you log or send the search to a project, your question is saved with it.</p>
        </Hint>
      </div>
      <AiError message={error} className="mt-3" />

      {built && (
        <div className="mt-4 border-t border-line pt-3">
          <AiLabel note="AI drafted these concepts and words from your question. MeSH headings were checked against MeSH; the words were not. Edit the query before you search." />
          <ul className="mt-2 space-y-2">
            {built.concepts.map((c, i) => (
              <li key={i} className={`text-sm ${c.useInSearch ? "text-navy" : "text-navy/50"}`}>
                <span className="font-medium">{c.role}:</span> {c.label}{!c.useInSearch && " (not searched)"}
                {(c.mesh.length > 0 || c.freeText.length > 0) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {c.mesh.map((m) => <MeshChip key={m.term} m={m} />)}
                    {c.freeText.length > 0 && <span className="text-xs text-navy/70">{c.freeText.join(" · ")}</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {built.note && <p className="mt-2 text-xs text-navy/70">{built.note}</p>}
          {missing > 0 && <p className="mt-2 text-xs text-amber-900">{missing === 1 ? "1 heading was" : `${missing} headings were`} not found in MeSH and left out.</p>}
          {unchecked > 0 && (
            <p className="mt-2 text-xs text-amber-900">
              MeSH could not be checked just now, so {unchecked === 1 ? "1 heading was" : `${unchecked} headings were`} left out.{" "}
              <button type="button" onClick={checkAgain} disabled={checking} className="font-medium text-cobalt underline disabled:opacity-50">{checking ? "Checking..." : "Check again"}</button>
            </p>
          )}

          <div role="tablist" aria-label="Search in" className="mt-3 inline-flex rounded-md border border-navy/25 p-0.5">
            {([["pubmed", "PubMed with MeSH"], ["all", "All databases"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={target === k} onClick={() => setTarget(k)}
                className={`rounded px-3 py-1.5 text-xs font-medium ${target === k ? "bg-cobalt text-white" : "text-navy hover:text-cobalt"}`}>{l}</button>
            ))}
          </div>
          <label htmlFor="lit-question-query" className="mt-2 block text-xs font-medium text-navy/70">{target === "pubmed" ? "PubMed query" : "Keywords for all databases"}</label>
          <textarea id="lit-question-query" rows={5} spellCheck={false} className={`${input} font-mono`} value={text} maxLength={max}
            onChange={(e) => setTexts((t) => ({ ...t, [target]: e.target.value }))} />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" disabled={!text.trim()} onClick={() => { onRun({ target, text: text.trim(), question: built.question, drafted: target === "pubmed" ? built.pubmed : built.keywords }); setOpen(false); }}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">
              <Search className="h-4 w-4" aria-hidden="true" />{target === "pubmed" ? "Search PubMed" : "Search all databases"}
            </button>
            <Hint label={target === "pubmed" ? "About this query" : "About these keywords"}>{target === "pubmed"
              ? <p>MeSH headings and [tiab] (title and abstract) words, joined with OR within a concept and AND between concepts. MeSH headings include their narrower terms.</p>
              : <p>The same concepts as plain words, because the other databases do not use MeSH. PubMed is searched with these words too.</p>}</Hint>
          </div>
        </div>
      )}
    </section>
  );
}
