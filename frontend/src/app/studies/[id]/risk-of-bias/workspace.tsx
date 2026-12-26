"use client";

import { useMemo, useState, useTransition } from "react";
import { Download, FileText, Plus, Sparkles, Trash2 } from "lucide-react";
import { AiButton } from "@/components/ai";
import { PdfBeside, WithPdf, type PdfView } from "@/components/review/pdf-beside";
import type { StudyPdf } from "@/lib/review/pdf-passages";
import { robQuestions, type RobSuggestion } from "@/lib/review/rob-suggest";
import { suggestRiskOfBias } from "./ai-actions";
import { Hint } from "@/components/ds/hint";
import type { IncludedStudy } from "@/lib/review/included";
import {
  applicabilityOverall, checklistCounts, cleanAnswers, cleanChecklistAnswers, cleanStarAnswers, levelOf, nosRating, plotRows, starCounts, suggestedFor, suggestedOverall, summarySvg, toolById, TOOLS, trafficLightSvg,
  type Answers, type StarAnswers, type Tool, type ToolId,
} from "@/lib/review/rob";
import { deleteAssessment, saveAssessment, setAssessmentChecked, type SavedAssessment } from "./actions";

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
const primary = "rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50";
const field = "w-full rounded-md border border-navy/25 bg-white px-2.5 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const TONE_CLASS = { low: "bg-teal text-white", some: "bg-amber-500 text-white", high: "bg-red-600 text-white", critical: "bg-red-900 text-white", unclear: "bg-slate-500 text-white" } as const;
const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "review";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
async function pngFromSvg(svg: string): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("image")); img.src = url; });
    const scale = 2, canvas = document.createElement("canvas");
    canvas.width = img.width * scale; canvas.height = img.height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
    return await new Promise((ok) => canvas.toBlob((b) => ok(b), "image/png"));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

/** The overall judgement shown for an assessment: the assessor's, or the one the tool suggests. */
function overallOf(tool: Tool, a: { answers: unknown; overall: string | null }): string | null {
  if (a.overall) return a.overall;
  return suggestedFor(tool, a.answers);
}

/** The answers every independent assessment shares, as the start of the agreed one; where they differ the item is left blank. */
function agreedAnswers(tool: Tool, copies: SavedAssessment[]): unknown {
  if (tool.kind === "judgement") {
    const out: Answers = {};
    for (const d of tool.domains) { const ls = copies.map((c) => cleanAnswers(tool, c.answers)[d.id]?.level ?? ""); if (ls[0] && new Set(ls).size === 1) out[d.id] = { level: ls[0], support: "" }; }
    return out;
  }
  const all = copies.map((c) => (tool.kind === "stars" ? cleanStarAnswers(tool, c.answers) : cleanChecklistAnswers(tool, c.answers)));
  const out: StarAnswers = {};
  for (const k of new Set(all.flatMap((x) => Object.keys(x)))) { const vs = all.map((x) => x[k] ?? ""); if (vs[0] && new Set(vs).size === 1) out[k] = vs[0]; }
  return out;
}

/** The items the independent assessments disagree on, with each person's answer. */
function disagreements(tool: Tool, copies: SavedAssessment[], who: (id: string | null) => string): { item: string; answers: string }[] {
  if (tool.kind === "judgement") {
    return tool.domains.flatMap((d) => {
      const ls = copies.map((c) => cleanAnswers(tool, c.answers)[d.id]?.level ?? "");
      return new Set(ls).size > 1 ? [{ item: `${d.short} ${d.label}`, answers: copies.map((c, i) => `${who(c.reviewerId ?? null)}: ${levelOf(tool, ls[i])?.label ?? "not judged"}`).join("; ") }] : [];
    });
  }
  const items = tool.kind === "stars" ? tool.items.map((x) => ({ id: x.id, label: x.label, name: (v: string) => x.options.find((o) => o.id === v)?.label ?? "not answered" }))
    : tool.domains.map((q) => ({ id: q.id, label: `${q.short} ${q.label}`, name: (v: string) => tool.answers.find((a) => a.id === v)?.label ?? "not answered" }));
  const all = copies.map((c) => (tool.kind === "stars" ? cleanStarAnswers(tool, c.answers) : cleanChecklistAnswers(tool, c.answers)));
  return items.flatMap((it) => {
    const vs = all.map((x) => x[it.id] ?? "");
    return new Set(vs).size > 1 ? [{ item: it.label, answers: copies.map((c, i) => `${who(c.reviewerId ?? null)}: ${it.name(vs[i])}`).join("; ") }] : [];
  });
}

export function RobWorkspace({ studyId, studyTitle, canWrite, userId, studies, initial, names, plannedTool, dual = false, hidden = [], pdfs = {}, aiSuggestions = {} }: {
  studyId: string; studyTitle: string; canWrite: boolean; userId: string; studies: IncludedStudy[]; initial: SavedAssessment[]; names: Record<string, string>; plannedTool: ToolId;
  /** Two people assess each study on their own, then agree (set on the Data extraction page). */
  dual?: boolean;
  /** Other reviewers' own assessments not shown yet, because the signed-in person has not made theirs. */
  hidden?: { referenceId: string; tool: string; reviewerId: string }[];
  /** The PDF linked to each included study, for reading it beside the assessment. */
  pdfs?: Record<string, StudyPdf>;
  /** The signed-in person's AI suggestions, by "<reference id>:<tool>:<outcome>". */
  aiSuggestions?: Record<string, RobSuggestion[]>;
}) {
  const [toolId, setToolId] = useState<ToolId>(plannedTool);
  const [view, setView] = useState<"assess" | "plots">("assess");
  const [assessments, setAssessments] = useState(initial);
  const [editing, setEditing] = useState<{ referenceId: string; id: string | null; own?: boolean; agreeFrom?: SavedAssessment[] } | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const tool = toolById(toolId)!;
  const withTool = assessments.filter((a) => a.tool === toolId);
  // The agreed assessments are the review's result; with two assessors, each one's own sits beside them until they agree.
  const mine = withTool.filter((a) => !a.reviewerId);
  const copiesOf = (ref: string) => withTool.filter((a) => a.reviewerId && a.referenceId === ref);
  const label = useMemo(() => new Map(studies.map((s) => [s.id, s.label])), [studies]);
  const who = (id: string | null) => (id === userId ? "you" : id ? names[id] ?? "another reviewer" : "");

  if (!studies.length) return <p className="mt-6 rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">No studies are included at full text yet. Include them on the Screening tab, then assess them here.</p>;

  const plotData = plotRows(tool, mine.filter((a) => label.has(a.referenceId)).map((a) => ({ label: `${label.get(a.referenceId)}${a.outcome ? ` (${a.outcome})` : ""}`, answers: a.answers, overall: a.overall })));

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-end gap-3">
        <div><label htmlFor="rob-tool" className="block text-xs text-navy/70">Tool</label>
          <select id="rob-tool" className={`${field} sm:w-72`} value={toolId} onChange={(e) => { setToolId(e.target.value as ToolId); setEditing(null); }}>
            {TOOLS.map((t) => <option key={t.id} value={t.id}>{t.name}: {t.use}</option>)}
          </select></div>
        <div role="tablist" aria-label="Risk of bias view" className="flex gap-2">
          {([["assess", `Assessments (${mine.length})`], ["plots", "Plots"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
              className={`rounded-md border px-4 py-2 text-sm font-medium ${view === k ? "border-cobalt bg-cobalt text-white" : "border-navy/25 bg-white text-navy hover:border-cobalt"}`}>{l}</button>
          ))}
        </div>
        <Hint label="About the tools" className="w-full">
          <p>Each domain shows a short question to orient you. Use the tool&apos;s own guidance for the full signalling questions.</p>
          <p>The overall judgement follows the tool&apos;s rule from your domain judgements unless you choose another. RoB 2 suggests the worst domain; several domains with some concerns can still justify high risk, and that is your call.</p>
          <p>Newcastle-Ottawa ratings use the good, fair and poor thresholds reviews usually report; the cross-sectional version uses Herzog and colleagues&apos; very good to unsatisfactory bands.</p>
          <p>JBI and CASP checklists record yes, no or unclear for each question. They suggest no overall result: whether to include, exclude or seek more information is your decision.</p>
          <p>{dual ? "Two people assess each study on their own; you see the other's judgements only after saving yours. Then agree on one assessment, which the plots use." : "A second person can mark each assessment as checked. To have two people assess each study independently, switch it on under Data extraction."}</p>
        </Hint>
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-md px-3 py-2 text-sm ${message.ok ? "bg-soft text-navy" : "border border-red-200 bg-red-50 text-red-800"}`}>{message.text}</p>}

      {view === "plots" ? (
        <section className="mt-4 space-y-4">
          {plotData.length === 0 ? <p className="rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">No assessments with {tool.name} yet.</p> : (
            ([["Traffic-light plot", "traffic_light", trafficLightSvg(tool, plotData)], ["Summary plot", "summary", summarySvg(tool, plotData)]] as const).map(([title, slug, svg]) => (
              <div key={slug}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-navy">{title}</p>
                  <button type="button" className={btn} onClick={() => download(`${fileSafe(studyTitle)}_${tool.id}_${slug}.svg`, new Blob([svg], { type: "image/svg+xml" }))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> SVG</button>
                  <button type="button" className={btn} onClick={() => void pngFromSvg(svg).then((b) => b && download(`${fileSafe(studyTitle)}_${tool.id}_${slug}.png`, b))}><Download className="h-3.5 w-3.5" aria-hidden="true" /> PNG (for Word)</button>
                </div>
                <div className="mt-2 overflow-x-auto rounded-md border border-line bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
              </div>
            ))
          )}
          <p className="text-xs text-navy/60">The summary plot counts each assessment once (not weighted by study size).</p>
        </section>
      ) : (
        <ul className="mt-4 space-y-3">
          {studies.map((s) => {
            const done = mine.filter((a) => a.referenceId === s.id);
            return (
              <li key={s.id} className="rounded-md border border-line bg-white p-3">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-navy">{s.label}</p>
                    <p className="text-xs text-navy/70">{s.link ? <a href={s.link} target="_blank" rel="noopener noreferrer" className="hover:text-cobalt">{s.title}</a> : s.title}</p>
                {s.reports.length > 0 && <p className="text-xs text-navy/60">Also reported in {s.reports.map((x) => x.label).join("; ")}</p>}
                  </div>
                  {canWrite && !dual && (done.length === 0 || tool.perOutcome) && (
                    <button type="button" className={btn} onClick={() => setEditing({ referenceId: s.id, id: null })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {done.length ? "Another outcome" : "Assess"}</button>
                  )}
                  {canWrite && dual && (copiesOf(s.id).every((c) => c.reviewerId !== userId) || tool.perOutcome) && (
                    <button type="button" className={btn} onClick={() => setEditing({ referenceId: s.id, id: null, own: true })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> {copiesOf(s.id).some((c) => c.reviewerId === userId) ? "Another outcome" : "Assess"}</button>
                  )}
                  {canWrite && dual && copiesOf(s.id).some((c) => c.reviewerId === userId) && copiesOf(s.id).some((c) => c.reviewerId !== userId) && (done.length === 0 || tool.perOutcome) && (
                    <button type="button" className={btn} onClick={() => setEditing({ referenceId: s.id, id: null, agreeFrom: copiesOf(s.id) })}>Agree on the assessment</button>
                  )}
                </div>
                {done.map((a) => {
                  const o = levelOf(tool, overallOf(tool, a));
                  return (
                    <div key={a.id} className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-xs text-navy/75">
                      {a.outcome && <span className="font-medium text-navy">{a.outcome}:</span>}
                      {o ? <span className={`rounded px-1.5 py-0.5 font-medium ${TONE_CLASS[o.tone]}`}>{o.label}</span> : <span className="text-navy/55">Not finished</span>}
                      <span>Assessed by {who(a.assessedBy)}.{a.checkedBy ? ` Checked by ${who(a.checkedBy)}.` : " Not checked yet."}</span>
                      <button type="button" className={`${btn} ml-auto`} onClick={() => setEditing(editing?.id === a.id ? null : { referenceId: s.id, id: a.id })}>{editing?.id === a.id ? "Close" : canWrite ? "Edit" : "View"}</button>
                    </div>
                  );
                })}
                {dual && (copiesOf(s.id).length > 0 || hidden.some((h) => h.referenceId === s.id && h.tool === toolId)) && (
                  <div className="mt-2 border-t border-line pt-2 text-xs text-navy/75">
                    <p className="font-medium text-navy">Independent assessments</p>
                    {copiesOf(s.id).map((a) => {
                      const o = levelOf(tool, overallOf(tool, a));
                      return (
                        <div key={a.id} className="mt-1 flex flex-wrap items-center gap-2">
                          <span>{who(a.reviewerId ?? null)}{a.outcome ? ` (${a.outcome})` : ""}:</span>
                          {o ? <span className={`rounded px-1.5 py-0.5 font-medium ${TONE_CLASS[o.tone]}`}>{o.label}</span> : <span className="text-navy/55">Not finished</span>}
                          {a.reviewerId === userId && <button type="button" className={`${btn} ml-auto`} onClick={() => setEditing(editing?.id === a.id ? null : { referenceId: s.id, id: a.id, own: true })}>{editing?.id === a.id ? "Close" : "Edit yours"}</button>}
                        </div>
                      );
                    })}
                    {hidden.filter((h) => h.referenceId === s.id && h.tool === toolId).map((h, i) => <p key={i} className="mt-1 text-navy/60">{who(h.reviewerId)} has assessed it. You see their judgements once you save yours.</p>)}
                    {(() => {
                      const cs = copiesOf(s.id);
                      if (cs.length < 2 || !cs.some((c) => c.reviewerId === userId)) return null;
                      const d = disagreements(tool, cs, who);
                      return d.length ? <ul className="mt-1 list-disc pl-4 text-amber-900">{d.map((x) => <li key={x.item}>{x.item}: {x.answers}</li>)}</ul> : <p className="mt-1 text-teal">The assessments agree on every item.</p>;
                    })()}
                  </div>
                )}
                {editing?.referenceId === s.id && (
                  <AssessmentForm key={`${toolId}-${editing.id ?? "new"}-${editing.own ? "own" : "agreed"}`} studyId={studyId} tool={tool} canWrite={canWrite} userId={userId} referenceId={s.id}
                    own={!!editing.own} prefill={editing.agreeFrom ? { answers: agreedAnswers(tool, editing.agreeFrom), outcome: editing.agreeFrom.find((c) => c.outcome)?.outcome ?? "" } : null}
                    assessment={assessments.find((a) => a.id === editing.id) ?? null} pdf={pdfs[s.id] ?? null} aiSuggestions={aiSuggestions}
                    onClose={() => setEditing(null)} onError={(t) => setMessage({ ok: false, text: t })}
                    onSaved={(a) => { setAssessments((all) => [...all.filter((x) => x.id !== a.id), a]); setEditing({ referenceId: s.id, id: a.id }); setMessage({ ok: true, text: "Saved." }); }}
                    onDeleted={(id) => { setAssessments((all) => all.filter((x) => x.id !== id)); setEditing(null); setMessage({ ok: true, text: "Assessment deleted." }); }}
                    onChecked={(id, checkedBy) => setAssessments((all) => all.map((x) => (x.id === id ? { ...x, checkedBy } : x)))} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AssessmentForm({ studyId, tool, canWrite, userId, referenceId, assessment, onSaved, onDeleted, onChecked, onClose, onError, own = false, prefill = null, pdf = null, aiSuggestions = {} }: {
  studyId: string; tool: Tool; canWrite: boolean; userId: string; referenceId: string; assessment: SavedAssessment | null;
  pdf?: StudyPdf | null; aiSuggestions?: Record<string, RobSuggestion[]>;
  onSaved: (a: SavedAssessment) => void; onDeleted: (id: string) => void; onChecked: (id: string, by: string | null) => void; onClose: () => void; onError: (t: string) => void;
  /** The signed-in person's own independent assessment (two assessors), not the agreed one. */
  own?: boolean;
  /** Where a new agreed assessment starts: the answers the independent ones share. */
  prefill?: { answers: unknown; outcome: string } | null;
}) {
  const start0 = assessment?.answers ?? prefill?.answers;
  const [answers, setAnswers] = useState<Answers>(() => (tool.kind === "judgement" ? cleanAnswers(tool, start0) : {}));
  const [stars, setStars] = useState<StarAnswers>(() => (tool.kind === "stars" ? cleanStarAnswers(tool, start0) : tool.kind === "checklist" ? cleanChecklistAnswers(tool, start0) : {}));
  const [outcome, setOutcome] = useState(assessment?.outcome ?? prefill?.outcome ?? "");
  const [overall, setOverall] = useState(assessment?.overall ?? "");
  const [pending, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  // AI suggestions from the study's PDF, each used by the assessor one at a time; the PDF sits beside the form.
  const [ai, setAi] = useState<RobSuggestion[]>(() => aiSuggestions[`${referenceId}:${tool.id}:${tool.perOutcome ? (assessment?.outcome ?? prefill?.outcome ?? "") : ""}`] ?? []);
  const [aiBusy, setAiBusy] = useState(false);
  const [pdfView, setPdfView] = useState<PdfView | null>(null);
  const aiFor = (key: string) => ai.find((x) => x.key === key);
  const askAi = async () => {
    setAiBusy(true);
    try {
      const r = await suggestRiskOfBias(studyId, referenceId, tool.id, tool.perOutcome ? outcome : "", crypto.randomUUID());
      if (!r.ok) { onError(r.error); return; }
      setAi(r.suggestions);
      const first = r.suggestions.find((x) => x.quote);
      setPdfView({ pdf: r.pdf, page: first?.page ?? 1, quote: first?.quote ?? null });
    } catch { onError("The suggestions could not be made. Try again."); } finally { setAiBusy(false); }
  };
  const optionLabel = (key: string, choice: string) => robQuestions(tool).find((q) => q.key === key)?.options.find((o) => o.id === choice)?.label ?? choice;
  const use = (s: RobSuggestion) => {
    if (tool.kind === "judgement") {
      setAnswers((x) => {
        const had = x[s.key] ?? { level: "", support: "" };
        const support = had.support.trim() ? had.support : `${s.reason}${s.quote ? ` "${s.quote}"${s.page ? ` (page ${s.page})` : ""}` : ""}`.slice(0, 2000);
        return { ...x, [s.key]: { level: s.choice, support } };
      });
    } else setStars((x) => ({ ...x, [s.key]: s.choice }));
  };
  const note = (key: string) => {
    const s = aiFor(key);
    if (!s) return null;
    return <RobNote s={s} label={optionLabel(key, s.choice)} canUse={canWrite} onUse={() => use(s)} onShow={pdf && s.quote ? () => setPdfView({ pdf, page: s.page ?? 1, quote: s.quote }) : null} />;
  };
  const suggested = tool.kind === "stars" ? nosRating(tool, stars) : tool.kind === "checklist" ? null : suggestedOverall(tool, answers);
  const app = tool.kind === "judgement" ? applicabilityOverall(tool, answers) : null;

  const save = () => start(async () => {
    const r = await saveAssessment(studyId, { id: assessment?.id ?? null, referenceId, tool: tool.id, outcome, answers: tool.kind === "judgement" ? answers : stars, overall: overall || null, own });
    if (r.ok) onSaved(r.assessment); else onError(r.error);
  });
  const remove = () => start(async () => { if (!assessment) return; const r = await deleteAssessment(studyId, assessment.id); if (r.ok) onDeleted(assessment.id); else onError(r.error); });
  const check = (on: boolean) => start(async () => { if (!assessment) return; const r = await setAssessmentChecked(studyId, assessment.id, on); if (r.ok) onChecked(assessment.id, r.checkedBy); else onError(r.error); });

  return (
    <WithPdf view={pdfView} pane={pdfView && <PdfBeside view={pdfView} onPage={(page) => setPdfView({ ...pdfView, page })} onClose={() => setPdfView(null)} />}>
    <form className="mt-3 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {pdf && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" className={btn} aria-pressed={!!pdfView} onClick={() => setPdfView(pdfView ? null : { pdf, page: 1, quote: null })}><FileText className="h-3.5 w-3.5" aria-hidden="true" /> {pdfView ? "Close PDF" : "Open PDF"}</button>
          {canWrite && <AiButton busy={aiBusy} busyLabel="Reading the PDF..." disabled={aiBusy || pending || (tool.perOutcome && !outcome.trim())} onClick={() => void askAi()} label={ai.length ? "Suggest again from the PDF" : "Suggest from the PDF"} />}
          <Hint compact label="About AI suggestions">The strongest model reads the study&apos;s PDF and suggests an answer for each {tool.kind === "judgement" ? "domain" : tool.kind === "stars" ? "item" : "question"}, with the words of the paper it relies on, checked against the PDF and highlighted on its page. Nothing changes until you press Use, and nothing is saved until you press Save. {tool.perOutcome ? "Enter the result or outcome first, as the judgement is for that result." : ""}</Hint>
        </div>
      )}
      <fieldset disabled={!canWrite || pending} className="space-y-3">
        {tool.perOutcome && (
          <div><label htmlFor={`rob-out-${referenceId}`} className="block text-xs text-navy/70">Result or outcome assessed</label>
            <input id={`rob-out-${referenceId}`} className={field} maxLength={200} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="For example, best-corrected visual acuity at 12 months" /></div>
        )}
        {tool.kind === "judgement" ? tool.domains.map((d) => {
          const a = answers[d.id] ?? { level: "", support: "" };
          const set = (patch: Partial<typeof a>) => setAnswers((x) => ({ ...x, [d.id]: { ...a, ...patch } }));
          return (
            <div key={d.id} className="rounded-md bg-paper p-2">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`rob-${referenceId}-${d.id}`} className="text-sm font-medium text-navy">{d.short} {d.label}</label>
                <Hint compact label={`About ${d.label}`}>{d.guide}</Hint>
              </div>
              <div className="mt-1 grid gap-2 sm:grid-cols-[12rem_1fr]">
                <select id={`rob-${referenceId}-${d.id}`} className={field} value={a.level} onChange={(e) => set({ level: e.target.value })}>
                  <option value="">Not judged</option>
                  {tool.levels.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
                <textarea aria-label={`Support for ${d.label}`} rows={2} maxLength={2000} className={field} value={a.support} onChange={(e) => set({ support: e.target.value })} placeholder="Support for the judgement, with quotes from the paper" />
              </div>
              {note(d.id)}
            </div>
          );
        }) : tool.kind === "checklist" ? tool.domains.map((q) => (
          <div key={q.id} className="grid items-center gap-1 sm:grid-cols-[1fr_12rem]">
            <label htmlFor={`jbi-${referenceId}-${q.id}`} className="text-sm text-navy"><span className="font-medium">{q.short}</span> {q.label}</label>
            <select id={`jbi-${referenceId}-${q.id}`} className={field} value={stars[q.id] ?? ""} onChange={(e) => setStars((x) => ({ ...x, [q.id]: e.target.value }))}>
              <option value="">Not answered</option>
              {tool.answers.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            <div className="sm:col-span-2">{note(q.id)}</div>
          </div>
        )) : tool.items.map((item) => (
          <div key={item.id}><label htmlFor={`nos-${referenceId}-${item.id}`} className="block text-xs text-navy/70">{item.label}</label>
            <select id={`nos-${referenceId}-${item.id}`} className={field} value={stars[item.id] ?? ""} onChange={(e) => setStars((x) => ({ ...x, [item.id]: e.target.value }))}>
              <option value="">Not answered</option>
              {item.options.map((o) => <option key={o.id} value={o.id}>{o.label}{o.stars ? " (star)" : ""}</option>)}
            </select>{note(item.id)}</div>
        ))}
        {tool.kind === "stars" && (() => { const c = starCounts(tool, stars); return <p className="text-xs text-navy/70">Stars: {tool.domains.map((d) => `${d.label.split(" (")[0]} ${c.byDomain[d.id]}`).join(", ")}; total {c.total} of {tool.maxStars}.</p>; })()}
        {tool.kind === "checklist" && (() => { const c = checklistCounts(tool, stars); return <p className="text-xs text-navy/70">{tool.answers.map((a) => `${a.label} ${c.byAnswer[a.id]}`).join(", ")}; {c.answered} of {tool.domains.length} answered.</p>; })()}
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
          <div><label htmlFor={`rob-overall-${referenceId}`} className="block text-xs text-navy/70">Overall {tool.kind === "stars" ? "rating" : tool.kind === "checklist" ? "appraisal" : "risk of bias"}</label>
            <select id={`rob-overall-${referenceId}`} className={field} value={overall} onChange={(e) => setOverall(e.target.value)}>
              <option value="">{tool.kind === "checklist" ? "Not decided" : suggested ? `As the tool suggests: ${levelOf(tool, suggested)?.label}` : "As the tool suggests (judge every domain first)"}</option>
              {tool.levels.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select></div>
          {app && <p className="self-end text-xs text-navy/70">Applicability concerns overall: {levelOf(tool, app)?.label}</p>}
        </div>
      </fieldset>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canWrite && <button type="submit" className={primary} disabled={pending}>{pending ? "Saving..." : "Save"}</button>}
        {canWrite && assessment && !own && !assessment.reviewerId && (assessment.checkedBy
          ? <button type="button" className={btn} disabled={pending} onClick={() => check(false)}>Take the check off</button>
          : assessment.assessedBy !== userId && <button type="button" className={btn} disabled={pending} onClick={() => check(true)}>Mark as checked</button>)}
        {canWrite && assessment && (confirmDelete
          ? <button type="button" className="rounded-md border border-red-600 bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50" disabled={pending} onClick={remove}>Delete this assessment</button>
          : <button type="button" className={btn} disabled={pending} onClick={() => setConfirmDelete(true)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete...</button>)}
        <button type="button" className={btn} onClick={onClose}>Close</button>
      </div>
    </form>
    </WithPdf>
  );
}

function RobNote({ s, label, canUse, onUse, onShow }: { s: RobSuggestion; label: string; canUse: boolean; onUse: () => void; onShow: (() => void) | null }) {
  return (
    <div className="mt-1.5 rounded-md border border-dashed border-navy/25 bg-soft/30 p-2 text-xs text-navy/80" aria-label="AI suggestion">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-cobalt-dark"><Sparkles className="h-3 w-3" aria-hidden="true" />AI suggests</span>
        <span className="rounded border border-navy/30 bg-white px-1.5 py-0.5 font-medium text-navy">{label}</span>
        {canUse && s.supported && <button type="button" onClick={onUse} className="ml-auto rounded-md border border-cobalt px-2 py-0.5 font-medium text-cobalt hover:bg-cobalt hover:text-white">Use</button>}
      </div>
      <p className="mt-1">{s.reason}</p>
      {s.quote && (
        <blockquote className="mt-1 border-l-2 border-teal pl-2 text-navy/70">&ldquo;{s.quote}&rdquo;{s.page ? ` (page ${s.page})` : ""}
          {onShow && <button type="button" onClick={onShow} className="ml-2 text-cobalt underline-offset-2 hover:underline">Show in the PDF</button>}
        </blockquote>
      )}
      {!s.supported && <p className="mt-1 text-navy/55">The words the AI relied on were not found in the PDF, so this suggestion cannot be used. Judge this one from the paper.</p>}
    </div>
  );
}
