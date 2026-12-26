"use client";

import { useMemo, useState, useTransition } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { toCsv } from "@/lib/builders/instruments";
import {
  CERTAINTY_LABEL, CERTAINTY_SYMBOL, DOMAINS, IMPORTANCE_LABEL, LEVEL_LABEL, UPGRADES, certaintyOf, domainHints, sofTable,
  type AnalysisFacts, type DomainId, type GradeOutcome, type Importance, type Level, type UpgradeId,
} from "@/lib/review/grade";
import { addGradeOutcomes, deleteGradeOutcome, saveGradeOutcome } from "./actions";

const btn = "inline-flex items-center gap-1 rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt disabled:opacity-50";
const input = "w-full rounded border border-navy/25 px-2 py-1 text-sm";
const TONE: Record<string, string> = { high: "bg-emerald-100 text-emerald-900", moderate: "bg-sky-100 text-sky-900", low: "bg-amber-100 text-amber-900", very_low: "bg-red-100 text-red-900" };
const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "review";
const cell = (c: string | number | null) => (c === null ? "" : String(c));

export function CertaintyWorkspace({ studyId, studyTitle, canWrite, initial, facts, analyses, extractionOutcomes }: {
  studyId: string; studyTitle: string; canWrite: boolean; initial: GradeOutcome[]; facts: Record<string, AnalysisFacts>;
  analyses: { id: string; title: string }[]; extractionOutcomes: string[];
}) {
  const [outcomes, setOutcomes] = useState(initial);
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const missing = extractionOutcomes.filter((n) => !outcomes.some((o) => o.name.toLowerCase() === n.toLowerCase()));
  const sof = useMemo(() => sofTable(outcomes, facts), [outcomes, facts]);

  const add = (names: string[]) => start(async () => {
    const r = await addGradeOutcomes(studyId, names);
    if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
    setOutcomes((x) => [...x, ...r.outcomes]); setName(""); setMessage(null);
    if (r.outcomes.length === 1) setOpen(r.outcomes[0].id);
  });

  return (
    <div className="mt-4 space-y-6">
      <div className="flex items-start gap-2 text-sm text-navy/70">
        <p>Rate how sure you can be of each outcome&apos;s result, then use the Summary of findings table in your report.</p>
        <Hint label="About GRADE">
          <p>GRADE starts evidence from randomised trials at high certainty and from observational studies at low. Each domain with a serious concern takes it down one level, and a very serious one two. Observational evidence with no concerns can go up for a large effect, a dose-response gradient, or confounding that would only reduce the effect.</p>
          <p className="mt-2">You make every judgement; ToProt adds them up and shows facts from the linked meta-analysis beside each domain. Write a short reason for each concern: it becomes a footnote of the table.</p>
        </Hint>
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-teal" : "text-red-700"}`}>{message.text}</p>}

      {canWrite && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${input} max-w-xs`} placeholder="Outcome, e.g. Visual acuity at 12 months" value={name} onChange={(e) => setName(e.target.value)} aria-label="Outcome" maxLength={300}
            onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) { e.preventDefault(); add([name]); } }} />
          <button type="button" className={btn} disabled={pending || !name.trim()} onClick={() => add([name])}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add outcome</button>
          {missing.length > 0 && <button type="button" className={btn} disabled={pending} onClick={() => add(missing)}>Add the extraction outcomes ({missing.length})</button>}
        </div>
      )}

      {outcomes.length === 0 ? (
        <p className="rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">No outcomes rated yet.</p>
      ) : (
        <ul className="space-y-2">
          {outcomes.map((o) => {
            const c = certaintyOf(o);
            return (
              <li key={o.id} className="rounded-md border border-line bg-white p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm font-medium text-navy">{o.name}</p>
                  <span className="text-xs text-navy/60">{IMPORTANCE_LABEL[o.importance]}</span>
                  {c.complete ? <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${TONE[c.certainty]}`}>{CERTAINTY_SYMBOL[c.certainty]} {CERTAINTY_LABEL[c.certainty]}</span> : <span className="text-xs text-navy/55">Not yet rated</span>}
                  <button type="button" className={btn} aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? "Close" : canWrite ? "Rate" : "View"}</button>
                </div>
                {open === o.id && (
                  <OutcomeForm key={o.id} studyId={studyId} outcome={o} canWrite={canWrite} facts={facts} analyses={analyses}
                    onSaved={(n) => { setOutcomes((x) => x.map((y) => (y.id === n.id ? n : y))); setMessage({ ok: true, text: `Saved "${n.name}".` }); }}
                    onDeleted={() => { setOutcomes((x) => x.filter((y) => y.id !== o.id)); setOpen(null); }} onError={(t) => setMessage({ ok: false, text: t })} />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {outcomes.length > 0 && (
        <section aria-labelledby="sof-h">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="sof-h" className="text-base font-semibold text-navy">Summary of findings</h2>
            <button type="button" className={btn} onClick={() => { const url = URL.createObjectURL(new Blob([toCsv(sof.columns, [...sof.rows.map((r) => r.map(cell)), [], ...sof.notes.map((n) => [n])])], { type: "text/csv;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = `${fileSafe(studyTitle)}_summary_of_findings.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV
            </button>
            <Hint label="Using the table">In Writing, Insert from the review places this table in a manuscript, and Update linked tables and figures refreshes it after you change a rating here.</Hint>
          </div>
          <div className="mt-2 overflow-x-auto rounded-md border border-line bg-white">
            <table className="min-w-[640px] text-left text-xs text-navy">
              <thead className="bg-navy/5"><tr>{sof.columns.map((h) => <th key={h} className="px-2 py-1.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody>{sof.rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((v, k) => <td key={k} className="px-2 py-1.5 align-top">{v ?? ""}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <ol className="mt-2 space-y-0.5 text-xs text-navy/65">{sof.notes.map((n) => <li key={n}>{n}</li>)}</ol>
        </section>
      )}
    </div>
  );
}

function OutcomeForm({ studyId, outcome, canWrite, facts, analyses, onSaved, onDeleted, onError }: {
  studyId: string; outcome: GradeOutcome; canWrite: boolean; facts: Record<string, AnalysisFacts>; analyses: { id: string; title: string }[];
  onSaved: (o: GradeOutcome) => void; onDeleted: () => void; onError: (t: string) => void;
}) {
  const [o, setO] = useState(outcome);
  const [pending, start] = useTransition();
  const f = o.analysisId ? facts[o.analysisId] ?? null : null;
  const hints = domainHints(f);
  const c = certaintyOf(o);
  const set = (patch: Partial<GradeOutcome>) => setO((x) => ({ ...x, ...patch }));
  const setDomain = (id: DomainId, level: Level | "", reason?: string) => setO((x) => {
    const d = { ...x.domains };
    if (!level) delete d[id]; else d[id] = { level, reason: reason ?? d[id]?.reason ?? "" };
    return { ...x, domains: d };
  });
  const ro = !canWrite;
  const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));

  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-xs text-navy/70">Outcome<input className={input} value={o.name} disabled={ro} maxLength={300} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="block text-xs text-navy/70">Importance
          <select className={input} value={o.importance} disabled={ro} onChange={(e) => set({ importance: e.target.value as Importance })}>
            {(Object.keys(IMPORTANCE_LABEL) as Importance[]).map((k) => <option key={k} value={k}>{IMPORTANCE_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="block text-xs text-navy/70">Evidence from
          <select className={input} value={o.start} disabled={ro} onChange={(e) => set({ start: e.target.value as "high" | "low" })}>
            <option value="high">Randomised trials (starts high)</option><option value="low">Observational studies (starts low)</option>
          </select>
        </label>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block text-xs text-navy/70 sm:col-span-3">Effect from a saved meta-analysis
          <select className={input} value={o.analysisId ?? ""} disabled={ro} onChange={(e) => set({ analysisId: e.target.value || null })}>
            <option value="">None (describe the effect below)</option>
            {analyses.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        </label>
        {f && f.estimate !== null && <p className="text-xs text-navy/65 sm:col-span-3">{f.k ?? "?"} studies; {f.measure} {f.estimate.toPrecision(3)} (95% CI {f.lo?.toPrecision(3)} to {f.hi?.toPrecision(3)}){f.I2 !== null ? `; I² ${f.I2.toFixed(0)}%` : ""}</p>}
        {f && (f.measure === "RR" || f.measure === "OR") && (
          <label className="block text-xs text-navy/70">Risk with comparator, per 1000<input className={input} inputMode="decimal" disabled={ro} value={o.assumedRisk ?? ""} onChange={(e) => set({ assumedRisk: numOrNull(e.target.value) })} /></label>
        )}
        <label className="block text-xs text-navy/70">Participants<input className={input} inputMode="numeric" disabled={ro} value={o.participants ?? ""} onChange={(e) => set({ participants: numOrNull(e.target.value) })} /></label>
        <label className="block text-xs text-navy/70">Studies<input className={input} inputMode="numeric" disabled={ro} placeholder={f?.k != null ? String(f.k) : ""} value={o.studies ?? ""} onChange={(e) => set({ studies: numOrNull(e.target.value) })} /></label>
        <label className="block text-xs text-navy/70 sm:col-span-3">Effect in words (optional)<textarea className={input} rows={2} disabled={ro} maxLength={1000} value={o.effectNote} onChange={(e) => set({ effectNote: e.target.value })} /></label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-navy">Reasons to lower certainty</legend>
        {DOMAINS.map((d) => {
          const j = o.domains[d.id];
          return (
            <div key={d.id} className="rounded border border-line p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 text-xs font-medium text-navy">{d.label} <Hint label={`About ${d.label.toLowerCase()}`}>{d.guide}</Hint></span>
                <select className="rounded border border-navy/25 px-1.5 py-0.5 text-xs" aria-label={d.label} disabled={ro} value={j?.level ?? ""} onChange={(e) => setDomain(d.id, e.target.value as Level | "")}>
                  <option value="">Not judged</option>
                  {(Object.keys(LEVEL_LABEL) as Level[]).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                </select>
              </div>
              {hints[d.id] && <p className="mt-1 text-xs text-navy/60">{hints[d.id]}</p>}
              {j && j.level !== "not_serious" && <input className={`${input} mt-1 text-xs`} placeholder="Reason (becomes a footnote)" aria-label={`${d.label}: reason`} disabled={ro} maxLength={1000} value={j.reason} onChange={(e) => setDomain(d.id, j.level, e.target.value)} />}
            </div>
          );
        })}
      </fieldset>

      {o.start === "low" && (
        <fieldset className="space-y-1">
          <legend className="text-xs font-semibold text-navy">Reasons to raise certainty</legend>
          {c.down > 0 && <p className="text-xs text-navy/60">Not applied while any domain lowers certainty.</p>}
          {UPGRADES.map((u) => (
            <label key={u.id} className="flex items-center gap-2 text-xs text-navy/75">
              <select className="rounded border border-navy/25 px-1.5 py-0.5 text-xs" disabled={ro} value={o.upgrades[u.id] ?? 0} onChange={(e) => { const n = Number(e.target.value); setO((x) => { const up = { ...x.upgrades }; if (n) up[u.id as UpgradeId] = n; else delete up[u.id as UpgradeId]; return { ...x, upgrades: up }; }); }}>
                <option value={0}>No</option><option value={1}>Up one</option>{u.max === 2 && <option value={2}>Up two</option>}
              </select>
              {u.label}
            </label>
          ))}
        </fieldset>
      )}

      <label className="block text-xs text-navy/70">Comments (optional)<textarea className={input} rows={2} disabled={ro} maxLength={2000} value={o.comments} onChange={(e) => set({ comments: e.target.value })} /></label>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-navy/70">Certainty: {c.complete ? <strong>{CERTAINTY_SYMBOL[c.certainty]} {CERTAINTY_LABEL[c.certainty]}</strong> : `judge all five domains (${CERTAINTY_LABEL[c.certainty]} so far)`}</span>
        {canWrite && (
          <>
            <button type="button" className={`${btn} ml-auto`} disabled={pending} onClick={() => start(async () => { const r = await saveGradeOutcome(studyId, o); if (r.ok) onSaved(r.outcome); else onError(r.error); })}>Save</button>
            <button type="button" className={btn} disabled={pending} aria-label={`Delete ${o.name}`} onClick={() => { if (!confirm(`Delete "${o.name}" and its ratings?`)) return; start(async () => { const r = await deleteGradeOutcome(studyId, o.id); if (r.ok) onDeleted(); else onError(r.error ?? "Could not delete."); }); }}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
          </>
        )}
      </div>
    </div>
  );
}
