"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Eye, LayoutList, Plus, Trash2, X } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { QUESTION_BLOCKS } from "@/lib/builders/questionnaire-blocks";
import { blankRow, canMoveDown, canMoveUp, conditionSources, duplicate, freshId, insertBlock, move, numbers, readRows, remove, writeRows, type ERow } from "@/lib/builders/questionnaire-edit";
import { answerProblem, nextAsked, type Answers } from "@/lib/builders/questionnaire-preview";
import { DONT_KNOW, MAIN_LANGUAGE, OTHER, QTYPES, REFUSED, SCALES, SCALE_POINTS, allowsOther, asType, buildQuestionnaire, choicesFor, hasChoices, isNumeric, languageLabel, type Question, type ScaleKind } from "@/lib/builders/questionnaire";
import type { Field } from "@/lib/tools/types";

const input = "mt-1 w-full min-w-0 rounded-md border border-navy/25 bg-white px-2.5 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";
const small = "block text-xs font-medium text-navy/70";
const iconBtn = "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md border border-navy/20 px-2 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:cursor-not-allowed disabled:opacity-40";
const typeLabel = (t: string) => QTYPES.find((x) => x.value === asType(t))?.label ?? "Free text";
const short = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The Questionnaire Builder's own editor: one card per question, reordering, copies, skip logic from dropdowns, ready-made blocks and a respondent preview. */
export function QuestionnaireEditor({ field, value, onChange, language = "" }: { field: Field; value: string; onChange: (next: string) => void; language?: string }) {
  const lang = languageLabel(language);
  const rows = useMemo(() => readRows(value), [value]);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const uid = useId();
  const nums = numbers(rows);
  const sections = [...new Set(rows.map((r) => r.section.trim()).filter(Boolean))];

  const set = (next: ERow[]) => onChange(writeRows(next));
  const patch = (i: number, p: Partial<ERow>) => set(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const say = (text: string) => setNotice(text);
  const newId = () => freshId(rows.map((r) => r.id));

  function add() {
    const id = newId();
    set([...rows, blankRow(id, rows.at(-1)?.section ?? "")]);
    setOpen((s) => new Set(s).add(id));
    say("");
  }
  function addBlock(blockId: string) {
    const block = QUESTION_BLOCKS.find((b) => b.id === blockId);
    if (!block) return;
    set(insertBlock(rows, block.rows, (taken) => freshId(taken)));
    say(`Added the ${block.name.toLowerCase()} block (${block.rows.length} items) at the end. Check the wording and answers suit your study.`);
  }
  function onRemove(i: number) {
    const { rows: next, freed } = remove(rows, i);
    set(next);
    say(freed.length ? `Removed. ${freed.length === 1 ? `Question ${freed[0]} is` : `Questions ${freed.join(", ")} are`} now asked always, because ${freed.length === 1 ? "it" : "they"} depended on the removed question.` : "Removed.");
  }
  function onCopy(i: number) {
    const id = newId();
    set(duplicate(rows, i, id));
    setOpen((s) => new Set(s).add(id));
    say("Copied below. Edit the copy so the two questions differ.");
  }

  return (
    <div className="min-w-0 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-navy">{field.label}</p>
        <button type="button" onClick={() => setPreviewing(true)} className="inline-flex items-center gap-1.5 rounded-md border border-cobalt px-3 py-1.5 text-xs font-medium text-cobalt-dark hover:bg-soft">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Preview as respondent
        </button>
      </div>
      <Hint label="How editing works" className="mt-1">
        <p>Tap a question to edit it. Use the arrows to reorder; skip logic stays with the question it points at, so moving questions never breaks it. A question cannot move above the question it depends on.</p>
        <p>Answer codes: options are coded 1, 2, 3 in order; Yes is 1 and No is 0; Other, please specify is 96, Don&apos;t know 88 and Refused 99. Notes show text to the interviewer or respondent and record nothing.</p>
      </Hint>
      <datalist id={`${uid}-sections`}>{sections.map((s) => <option key={s} value={s} />)}</datalist>

      <ol className="mt-3 space-y-2">
        {rows.map((r, i) => {
          const isOpen = open.has(r.id);
          const type = asType(r.type);
          const sources = conditionSources(rows, i);
          const src = sources.find((s) => s.id === r.showIfId);
          const id = (k: string) => `${uid}-${r.id}-${k}`;
          const condText = r.showIfId ? (src ? `if Q${src.n} is ${r.showIfValue}` : "condition needs fixing") : "";
          return (
            <li key={r.id} className="rounded-lg border border-line bg-paper">
              <button type="button" onClick={() => toggle(r.id)} aria-expanded={isOpen} aria-controls={id("body")} className="flex w-full items-start gap-3 p-3 text-left">
                <span className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${type === "note" ? "bg-navy/10 text-navy/70" : "bg-cobalt/10 text-cobalt-dark"}`}>{type === "note" ? "Note" : nums[i] || "–"}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${r.text.trim() ? "text-navy" : "italic text-navy/50"}`}>{r.text.trim() ? short(r.text.trim(), 90) : "New question"}</span>
                  <span className="mt-0.5 block text-xs text-navy/60">{[typeLabel(r.type), r.section.trim(), condText, type !== "note" && r.required === "no" ? "optional" : ""].filter(Boolean).join(" · ")}</span>
                </span>
                <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-navy/50 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
              {isOpen && (
                <div id={id("body")} className="space-y-3 border-t border-line p-3">
                  <div>
                    <label htmlFor={id("text")} className={small}>{type === "note" ? "Note text" : "Question"}</label>
                    <textarea id={id("text")} rows={2} className={input} value={r.text} placeholder={type === "note" ? "e.g. Read to the respondent: ..." : "Write one question"} onChange={(e) => patch(i, { text: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor={id("type")} className={small}>Answer type</label>
                      <select id={id("type")} className={input} value={type} onChange={(e) => patch(i, { type: e.target.value })}>
                        {QTYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={id("section")} className={small}>Section</label>
                      <input id={id("section")} list={`${uid}-sections`} className={input} value={r.section} placeholder="e.g. About you" onChange={(e) => patch(i, { section: e.target.value })} />
                    </div>
                  </div>

                  {(type === "single" || type === "multi") && (
                    <div>
                      <label htmlFor={id("options")} className={small}>Answer options (one per line)</label>
                      <textarea id={id("options")} rows={3} className={input} value={r.options} placeholder={"e.g.\nFever\nCough"} onChange={(e) => patch(i, { options: e.target.value })} />
                    </div>
                  )}
                  {type === "scale" && (
                    <div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor={id("scale")} className={small}>Scale</label>
                          <select id={id("scale")} className={input} value={(SCALES as Record<string, unknown>)[r.scale ?? ""] ? r.scale : "agreement"} onChange={(e) => patch(i, { scale: e.target.value })}>
                            {(Object.keys(SCALES) as ScaleKind[]).map((k) => <option key={k} value={k}>{SCALES[k].label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={id("points")} className={small}>Points</label>
                          <select id={id("points")} className={input} value={(SCALE_POINTS as number[]).includes(Number(r.points)) ? r.points : "5"} onChange={(e) => patch(i, { points: e.target.value })}>
                            {SCALE_POINTS.map((p) => <option key={p} value={String(p)}>{p}</option>)}
                          </select>
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-navy/60">{choicesFor({ ...r, dk: "", refused: "" }).map(([c, l]) => `${c} ${l}`).join(" · ")}</p>
                    </div>
                  )}
                  {hasChoices(type) && (
                    <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-navy">
                      <legend className="sr-only">Extra answers</legend>
                      {allowsOther(type) && <Check label={`${OTHER[1]} (${OTHER[0]})`} checked={r.other === "yes"} onChange={(v) => patch(i, { other: v ? "yes" : "" })} />}
                      <Check label={`${DONT_KNOW[1]} (${DONT_KNOW[0]})`} checked={r.dk === "yes"} onChange={(v) => patch(i, { dk: v ? "yes" : "" })} />
                      <Check label={`${REFUSED[1]} (${REFUSED[0]})`} checked={r.refused === "yes"} onChange={(v) => patch(i, { refused: v ? "yes" : "" })} />
                    </fieldset>
                  )}
                  {isNumeric(type) && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label htmlFor={id("unit")} className={small}>Unit</label>
                        <input id={id("unit")} className={input} value={r.unit} placeholder="years" onChange={(e) => patch(i, { unit: e.target.value })} />
                      </div>
                      <div>
                        <label htmlFor={id("min")} className={small}>Lowest</label>
                        <input id={id("min")} inputMode="decimal" className={input} value={r.min ?? ""} placeholder="any" onChange={(e) => patch(i, { min: e.target.value })} />
                      </div>
                      <div>
                        <label htmlFor={id("max")} className={small}>Highest</label>
                        <input id={id("max")} inputMode="decimal" className={input} value={r.max ?? ""} placeholder="any" onChange={(e) => patch(i, { max: e.target.value })} />
                      </div>
                    </div>
                  )}

                  {lang && <Translation row={r} lang={lang} idFor={id} onChange={(p) => patch(i, p)} />}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor={id("cond")} className={small}>{type === "note" ? "Show this note" : "Ask this question"}</label>
                      <select id={id("cond")} className={input} value={src ? r.showIfId : r.showIfId ? "missing" : ""} onChange={(e) => {
                        const s = sources.find((x) => x.id === e.target.value);
                        patch(i, { showIfId: s?.id ?? "", showIfValue: s?.answers[0] ?? "", showIf: "" });
                      }}>
                        <option value="">Always</option>
                        {r.showIfId && !src && <option value="missing" disabled>Needs fixing: choose an earlier question</option>}
                        {sources.map((s) => <option key={s.id} value={s.id}>Only if {s.n}. {short(s.text, 40)}</option>)}
                      </select>
                    </div>
                    {src && (
                      <div>
                        <label htmlFor={id("condv")} className={small}>is answered</label>
                        <select id={id("condv")} className={input} value={src.answers.includes(r.showIfValue ?? "") ? r.showIfValue : ""} onChange={(e) => patch(i, { showIfValue: e.target.value })}>
                          {!src.answers.includes(r.showIfValue ?? "") && <option value="" disabled>Choose an answer</option>}
                          {src.answers.map((a) => <option key={a} value={a}>{a}</option>)}
                        </select>
                      </div>
                    )}
                  </div>

                  {type !== "note" && <Check label="Required" checked={r.required !== "no"} onChange={(v) => patch(i, { required: v ? "yes" : "no" })} />}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" className={iconBtn} disabled={!canMoveUp(rows, i)} onClick={() => set(move(rows, i, -1))} aria-label="Move up" title={i > 0 && !canMoveUp(rows, i) ? "It depends on the question above" : "Move up"}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={iconBtn} disabled={!canMoveDown(rows, i)} onClick={() => set(move(rows, i, 1))} aria-label="Move down" title={i < rows.length - 1 && !canMoveDown(rows, i) ? "The question below depends on it" : "Move down"}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={iconBtn} onClick={() => onCopy(i)}><Copy className="h-3.5 w-3.5" aria-hidden="true" /> Duplicate</button>
                    <button type="button" className={`${iconBtn} ml-auto hover:border-red-600 hover:text-red-700`} onClick={() => onRemove(i)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {notice && <p role="status" className="mt-2 text-xs text-navy/70">{notice}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={add} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add question
        </button>
        <details className="group relative">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt [&::-webkit-details-marker]:hidden">
            <LayoutList className="h-3.5 w-3.5" aria-hidden="true" /> Add a ready-made block
          </summary>
          <ul className="mt-2 w-72 max-w-[calc(100vw-4rem)] space-y-1 rounded-lg border border-line bg-white p-2 shadow-sm">
            {QUESTION_BLOCKS.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={(e) => { addBlock(b.id); (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); }} className="w-full rounded-md px-2 py-1.5 text-left hover:bg-soft">
                  <span className="block text-sm font-medium text-navy">{b.name}</span>
                  <span className="block text-xs text-navy/60">{b.summary}</span>
                </button>
              </li>
            ))}
            <li className="px-2 pt-1 text-xs text-navy/55">Plain generic questions written for this tool, not validated scales. Adapt them to your setting.</li>
          </ul>
        </details>
      </div>

      {previewing && <Preview rows={rows} language={lang} onClose={() => setPreviewing(false)} />}
    </div>
  );
}

/** The question and each answer in the second language, one box per answer in the same order as the English. */
function Translation({ row, lang, idFor, onChange }: { row: ERow; lang: string; idFor: (k: string) => string; onChange: (p: Partial<ERow>) => void }) {
  const choices = choicesFor(row);
  const labels2 = (row.options2 ?? "").split("\n");
  const setLabel = (k: number, v: string) => onChange({ options2: choices.map((_, j) => (j === k ? v.replace(/\n/g, " ") : labels2[j] ?? "")).join("\n") });
  return (
    <div className="rounded-md border border-dashed border-navy/20 p-2.5">
      <label htmlFor={idFor("text2")} className={small}>{asType(row.type) === "note" ? "Note" : "Question"} in {lang}</label>
      <textarea id={idFor("text2")} rows={2} className={input} value={row.text2 ?? ""} placeholder={row.text.trim() || "Translation"} onChange={(e) => onChange({ text2: e.target.value })} />
      {choices.length > 0 && (
        <fieldset className="mt-2">
          <legend className={small}>Answers in {lang}</legend>
          <div className="mt-1 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {choices.map(([code, l], k) => (
              <input key={`${code}-${k}`} aria-label={`${l} in ${lang}`} className={`${input} mt-0`} value={labels2[k] ?? ""} placeholder={l} onChange={(e) => setLabel(k, e.target.value)} />
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex min-h-9 items-center gap-2 text-sm text-navy">
      <input type="checkbox" className="h-4 w-4 accent-cobalt" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** One question at a time with skip logic working. Answers live only in this component and vanish when it closes. */
function Preview({ rows, language, onClose }: { rows: ERow[]; language: string; onClose: () => void }) {
  const [inSecond, setInSecond] = useState(false);
  const built = useMemo(() => buildQuestionnaire(rows), [rows]);
  const qs = built.ok ? built.questions : [];
  const [answers, setAnswers] = useState<Answers>({});
  const [others, setOthers] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<number[]>([]);
  const [at, setAt] = useState(() => nextAsked(qs, {}, -1));
  const [problem, setProblem] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const q = at >= 0 ? qs[at] : null;
  const answer = q ? answers[q.id] : undefined;
  const setAnswer = (v: string | string[]) => { if (q) { setAnswers((a) => ({ ...a, [q.id]: v })); setProblem(""); } };
  function next() {
    if (!q) return;
    const p = answerProblem(q, answers[q.id], others[q.id]);
    if (p) { setProblem(p); return; }
    setHistory((h) => [...h, at]);
    setAt(nextAsked(qs, answers, at));
  }
  function back() {
    const prev = history.at(-1);
    if (prev === undefined) return;
    setProblem("");
    setAt(prev);
    setHistory(history.slice(0, -1));
  }
  function restart() {
    setAnswers({}); setOthers({}); setHistory([]); setProblem("");
    setAt(nextAsked(qs, {}, -1));
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <p id={titleId} className="text-sm font-semibold text-navy">Preview as respondent</p>
          <p className="text-xs text-navy/60">Answers are not saved.</p>
        </div>
        {language && (
          <div className="ml-auto flex rounded-md border border-navy/20 text-xs" role="group" aria-label="Language">
            {[[false, MAIN_LANGUAGE], [true, language]].map(([v, name]) => (
              <button key={String(v)} type="button" aria-pressed={inSecond === v} onClick={() => setInSecond(v as boolean)} className={`px-2.5 py-1.5 ${inSecond === v ? "bg-cobalt text-white" : "text-navy"}`}>{String(name).replace(/\s*\(.*\)$/, "")}</button>
            ))}
          </div>
        )}
        <button ref={closeRef} type="button" onClick={onClose} className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-navy/20 text-navy hover:border-cobalt hover:text-cobalt" aria-label="Close preview">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-xl">
          {!built.ok ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">Fix this before previewing: {built.error}</p>
          ) : q ? (
            <QuestionView q={q} second={inSecond} answer={answer} other={others[q.id] ?? ""} onAnswer={setAnswer} onOther={(t) => { setOthers((o) => ({ ...o, [q.id]: t })); setProblem(""); }} />
          ) : (
            <div className="text-center">
              <p className="text-lg font-semibold text-navy">End of the questionnaire</p>
              <p className="mt-1 text-sm text-navy/70">{history.length} screen{history.length === 1 ? "" : "s"} shown. Nothing was saved.</p>
            </div>
          )}
          {problem && <p role="alert" className="mt-4 text-sm text-red-700">{problem}</p>}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
        <button type="button" onClick={back} disabled={!history.length} className="rounded-md border border-navy/25 px-4 py-2 text-sm font-medium text-navy disabled:opacity-40">Back</button>
        {built.ok && (q ? (
          <button type="button" onClick={next} className="rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white hover:bg-cobalt-dark">Next</button>
        ) : (
          <button type="button" onClick={restart} className="rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white hover:bg-cobalt-dark">Start over</button>
        ))}
      </div>
    </div>
  );
}

function QuestionView({ q, second, answer, other, onAnswer, onOther }: { q: Question; second: boolean; answer: string | string[] | undefined; other: string; onAnswer: (v: string | string[]) => void; onOther: (t: string) => void }) {
  const text = second && q.text2 ? q.text2 : q.text;
  const labelAt = (k: number, l: string) => (second && q.labels2[k] ? q.labels2[k] : l);
  const fid = useId();
  const one = typeof answer === "string" ? answer : "";
  const many = Array.isArray(answer) ? answer : [];
  const choseOther = q.other && (q.type === "multi" ? many.includes(OTHER[0]) : one === OTHER[0]);
  const box = "w-full rounded-md border border-navy/25 bg-white px-3 py-2.5 text-base text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";
  return (
    <div>
      {q.section && <p className="text-xs font-semibold uppercase tracking-wide text-navy/55">{q.section}</p>}
      {q.type === "note" ? (
        <p className="mt-2 rounded-lg bg-soft p-4 text-base text-navy">{text}</p>
      ) : (
        <fieldset className="mt-2">
          <legend className="text-lg font-medium text-navy">
            <span className="text-navy/55">{q.n}. </span>{text}{!q.required && <span className="ml-1 text-sm font-normal text-navy/55">(optional)</span>}
          </legend>
          {q.type === "multi" && <p className="mt-1 text-sm text-navy/60">Select all that apply</p>}
          <div className="mt-4 space-y-2">
            {q.choices.length > 0 ? q.choices.map(([code, label], k) => {
              const checked = q.type === "multi" ? many.includes(code) : one === code;
              return (
                <label key={code} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-base ${checked ? "border-cobalt bg-soft" : "border-line"}`}>
                  <input type={q.type === "multi" ? "checkbox" : "radio"} name={fid} className="h-5 w-5 accent-cobalt" checked={checked}
                    onChange={() => onAnswer(q.type === "multi" ? (checked ? many.filter((c) => c !== code) : [...many, code]) : code)} />
                  <span className="text-navy">{labelAt(k, label)}</span>
                </label>
              );
            }) : isNumeric(q.type) ? (
              <div className="flex items-center gap-2">
                <input aria-label={q.text} inputMode={q.type === "integer" ? "numeric" : "decimal"} className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
                {q.unit && <span className="text-sm text-navy/70">{q.unit}</span>}
              </div>
            ) : q.type === "date" ? (
              <input aria-label={q.text} type="date" className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
            ) : q.type === "time" ? (
              <input aria-label={q.text} type="time" className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
            ) : q.type === "gps" ? (
              <p className="rounded-lg border border-dashed border-navy/25 p-4 text-sm text-navy/70">The phone records its location here. The preview does not ask for your location.</p>
            ) : (
              <textarea aria-label={q.text} rows={3} className={box} value={one} onChange={(e) => onAnswer(e.target.value)} />
            )}
          </div>
          {choseOther && (
            <div className="mt-3">
              <label htmlFor={`${fid}-other`} className="text-sm font-medium text-navy">Please specify the other answer</label>
              <input id={`${fid}-other`} className={`${box} mt-1`} value={other} onChange={(e) => onOther(e.target.value)} />
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}
