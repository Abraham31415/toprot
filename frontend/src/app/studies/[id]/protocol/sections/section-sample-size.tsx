"use client";

import { useEffect, useMemo, useState } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import type { SampleSizeResult } from "@/lib/protocol/sample-size";
import { designFamily, needsSampleSizeCalculation } from "@/lib/protocol/design-details";
import {
  SIZE_METHODS, cleanObjectiveSizes, cleanSources, defaultInputs, methodLabel, sizedObjectives, splitTotal, studySize, suggestMethod,
  type InputSource, type ObjectiveCalc, type ObjectiveResult, type ObjectiveSizes, type SizeMethod, type StudyAdjust,
} from "@/lib/protocol/objective-sample-size";
import { cleanSites } from "@/lib/protocol/sites";
import { Hint } from "@/components/ds/hint";
import { FigureFinder } from "./figure-finder";
import { SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { saveProtocolSection } from "../actions";
import { useProtocolLive } from "../protocol-context";

const control = "w-full min-w-0 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60";
const fmt = (n: number) => n.toLocaleString("en-GB");

/** The single calculation an older protocol saved, shown until calculations per objective replace it. */
function legacyResult(version: ProtocolVersionRow): { n: number; formula: string } | null {
  if (version.calculated_sample_size == null) return null;
  const stored = version.stress_test_results as (SampleSizeResult["stress_test"] & { formula_label?: string }) | null;
  return { n: version.calculated_sample_size, formula: stored?.formula_label ?? "" };
}

/**
 * Sample size per objective (reorganisation plan, PR 10): one calculation per specific objective with a suggested formula, or none with a
 * reason; the largest, after the study-wide adjustments, sets the study's sample size. Runs in the browser with the Research tools' engine.
 */
export function SectionSampleSize({ version, studyId, readOnly }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean }) {
  const { update, snapshot } = useProtocolLive();
  const [data, setData] = useState<ObjectiveSizes>(() => cleanObjectiveSizes(version.objective_sample_sizes));
  const [legacy] = useState(() => legacyResult(version));
  const summary = useMemo(() => studySize(snapshot.objectives, data), [snapshot.objectives, data]);
  // The study's sample size is the largest objective's after adjustments; until there is one, the earlier single calculation stands.
  const studyN = summary.final?.n ?? legacy?.n ?? null;
  const patch = { objective_sample_sizes: cleanObjectiveSizes(data), calculated_sample_size: studyN };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);

  useEffect(() => {
    update({ objective_sample_sizes: data, calculated_sample_size: studyN });
  }, [data, studyN, update]);

  const objectives = useMemo(() => sizedObjectives(snapshot.objectives), [snapshot.objectives]);
  const suggestionFor = (ref: string, description: string, question?: string | null): SizeMethod | "none" => {
    const outcomes = snapshot.variables.filter((v) => v.role === "outcome");
    const outcome = outcomes.find((v) => v.objective_refs?.includes(ref)) ?? outcomes[0];
    return suggestMethod({
      objective: description,
      question,
      analysis: (snapshot.analysis_plan ?? []).filter((p) => p.objective_ref === ref).map((p) => p.method).join(" "),
      outcomeType: outcome?.variable_type,
      design: snapshot.study_design,
    });
  };
  const setCalc = (ref: string, calc: ObjectiveCalc | null) => setData((d) => {
    const calcs = { ...d.calcs };
    if (calc) calcs[ref] = calc; else delete calcs[ref];
    return { ...d, calcs };
  });
  /** Fills one input with a published figure and keeps its study, unless the formula was changed meanwhile. */
  const applyFigure = (ref: string, method: string, field: string, value: number, source: InputSource) => setData((d) => {
    const calc = d.calcs[ref];
    if (!calc || calc.method !== method) return d;
    return { ...d, calcs: { ...d.calcs, [ref]: { ...calc, inputs: { ...calc.inputs, [field]: value }, sources: { ...calc.sources, [field]: source } } } };
  });
  const setAdjust = (p: Partial<StudyAdjust>) => setData((d) => ({ ...d, adjust: { ...d.adjust, ...p } }));
  const family = designFamily(snapshot.study_design);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-semibold text-navy">Sample size</h2>
        {!needsSampleSizeCalculation(snapshot.study_design) && (
          <p className="mt-1 text-sm text-navy/70">
            {({ qualitative: "A qualitative study", case_report: "A case report", systematic_review: "A review", narrative_review: "A review" } as Record<string, string>)[family ?? ""] ?? "This design"} does not usually calculate a sample size, so this section is optional.
            {family === "qualitative" ? " Explain how the number of participants is decided under Design details." : ""}
          </p>
        )}
        <Hint className="mt-1">
          <p>Each specific objective gets its own calculation. ToProt suggests a formula from the objective, its research question and its planned analysis, and you can pick another. An objective that only describes the participants, or a qualitative one, can be marked as needing none.</p>
          <p>The largest result, after allowing for non-response, a design effect and the population size, sets the study&apos;s sample size. The calculations run on your device with the same formulas as the free Research tools.</p>
        </Hint>
      </div>

      {legacy && !summary.largest && (
        <p className="rounded-lg border border-line bg-soft/60 p-3 text-sm text-navy/80">
          Earlier calculation: <strong>{fmt(legacy.n)}</strong>{legacy.formula ? ` (${legacy.formula})` : ""}. It is not linked to an objective, and stays the study&apos;s sample size until you calculate per objective below.
        </p>
      )}

      {objectives.length === 0 ? (
        <p className="text-sm text-navy/65">Add your objectives first. Each specific objective then gets its own calculation here.</p>
      ) : (
        summary.rows.map((row) => {
          const o = objectives.find((x) => x.ref === row.ref);
          return (
            <ObjectiveCard
              key={row.ref}
              label={row.label}
              description={row.description}
              calc={row.calc}
              result={row.result}
              largest={row.largest}
              suggested={suggestionFor(row.ref, row.description, o?.research_question)}
              readOnly={readOnly}
              onChange={(c) => setCalc(row.ref, c)}
              studyId={studyId}
              question={o?.research_question}
              onFigure={(method, field, value, source) => applyFigure(row.ref, method, field, value, source)}
            />
          );
        })
      )}

      {summary.largest && summary.final && (
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <h3 className="text-sm font-semibold text-navy">Study sample size</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <NumberField label="Non-response (%)" value={Math.round(data.adjust.nonresponse * 100)} min={0} max={90} step={1} disabled={readOnly} onChange={(v) => setAdjust({ nonresponse: Math.min(Math.max(v, 0), 90) / 100 })} />
            <NumberField label="Design effect (1 if none)" value={data.adjust.deff} min={1} max={20} step={0.1} disabled={readOnly} onChange={(v) => setAdjust({ deff: Math.min(Math.max(v, 1), 20) })} />
            <NumberField label="Population size (0 if large)" value={data.adjust.population} min={0} step={1} disabled={readOnly} onChange={(v) => setAdjust({ population: Math.max(Math.round(v), 0) })} />
          </div>
          <p className="text-sm text-navy">
            {summary.largest.label} needs the most, <strong>{fmt(summary.largest.n)}</strong>. After the adjustments the study needs <strong>{fmt(summary.final.n)}</strong> participants.
          </p>
          {summary.final.steps.length > 0 && (
            <details className="text-xs text-navy/70">
              <summary className="cursor-pointer">Show the adjustments</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{summary.final.steps.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </details>
          )}
          <SiteSplit version={version} studyId={studyId} total={summary.final.n} readOnly={readOnly} />
        </div>
      )}

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

function NumberField({ label, value, onChange, disabled, min, max, step }: {
  label: string; value: number; onChange: (v: number) => void; disabled?: boolean; min?: number; max?: number; step?: number;
}) {
  const [text, setText] = useState(String(value));
  const [synced, setSynced] = useState(value);
  // Follows the value when it changes from outside (a new formula), and keeps what is being typed otherwise.
  if (synced !== value) { setSynced(value); setText(String(value)); }
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-navy/75">
      {label}
      <input
        type="number" inputMode="decimal" value={text} min={min} max={max} step={step} disabled={disabled} className={control}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) { setSynced(v); onChange(v); }
        }}
      />
    </label>
  );
}

function ObjectiveCard({ label, description, calc, result, largest, suggested, readOnly, onChange, studyId, question, onFigure }: {
  label: string; description: string; calc: ObjectiveCalc | null; result: ObjectiveResult | null; largest: boolean;
  suggested: SizeMethod | "none"; readOnly: boolean; onChange: (c: ObjectiveCalc | null) => void;
  studyId: string; question?: string | null; onFigure: (method: string, field: string, value: number, source: InputSource) => void;
}) {
  const method = calc?.method ?? "";
  // A source holds only while its number is still in the box.
  const sources = calc ? cleanSources(calc.sources, calc.inputs) : {};
  const fields = calc && calc.method !== "none" ? SIZE_METHODS.find((m) => m.id === calc.method)?.fields ?? [] : [];
  const choose = (m: string) => {
    if (!m) return onChange(null);
    if (m === "none") return onChange({ method: "none", inputs: {}, reason: calc?.reason ?? "" });
    onChange({ method: m as SizeMethod, inputs: defaultInputs(m as SizeMethod) });
  };
  return (
    <div className={`flex flex-col gap-2 rounded-lg border p-3 ${largest ? "border-cobalt" : "border-line"}`}>
      <div>
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-navy">
          {label}
          {largest && <span className="rounded-full bg-cobalt px-2 py-0.5 text-xs text-white">Sets the sample size</span>}
        </p>
        <p className="line-clamp-2 text-xs text-navy/65">{description}</p>
      </div>
      <select value={method} disabled={readOnly} aria-label={`${label} formula`} onChange={(e) => choose(e.target.value)} className={control}>
        <option value="">Choose a formula (suggested: {methodLabel(suggested)})</option>
        {SIZE_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}{m.id === suggested ? " (suggested)" : ""}</option>)}
        <option value="none">No calculation needed{suggested === "none" ? " (suggested)" : ""}</option>
      </select>
      {calc?.method === "none" && (
        <input
          value={calc.reason ?? ""} disabled={readOnly} aria-label={`${label}: why no calculation is needed`}
          placeholder="Why, e.g. it describes the same participants"
          onChange={(e) => onChange({ method: "none", inputs: {}, reason: e.target.value })} className={control}
        />
      )}
      {calc && fields.length > 0 && (
        <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-3">
          {fields.map((f) => (
            <NumberField
              key={f.id} label={f.label} value={calc.inputs[f.id] ?? f.def} min={f.min} max={f.max} step={f.step} disabled={readOnly}
              onChange={(v) => onChange({ ...calc, inputs: { ...calc.inputs, [f.id]: v } })}
            />
          ))}
        </div>
      )}
      {fields.filter((f) => sources[f.id]).map((f) => (
        <p key={f.id} className="text-xs text-navy/75">{f.label}: {sources[f.id].shown} from <span className="font-medium text-navy">{sources[f.id].label}</span>, cited in your protocol.</p>
      ))}
      {calc && calc.method !== "none" && !readOnly && (
        <FigureFinder key={calc.method} studyId={studyId} label={label} objective={description} question={question} calc={{ ...calc, sources }} onUse={(field, value, source) => onFigure(calc.method, field, value, source)} />
      )}
      {result && (result.ok ? (
        <div className="text-sm text-navy">
          Needs <strong>{fmt(result.n)}</strong> participants before adjustments.
          <details className="text-xs text-navy/70">
            <summary className="cursor-pointer">Show the working</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">{result.steps.map((s, i) => <li key={i}>{s}</li>)}</ul>
          </details>
        </div>
      ) : <p className="text-sm text-red-700">{result.error}</p>)}
    </div>
  );
}

/** With several sites: share the study's total equally, or in proportion to each site's expected numbers, into the sites' planned sizes. */
function SiteSplit({ version, studyId, total, readOnly }: { version: ProtocolVersionRow; studyId: string; total: number; readOnly: boolean }) {
  const { update, snapshot } = useProtocolLive();
  const sites = snapshot.sites ?? cleanSites(version.sites, version.site);
  const [expected, setExpected] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What the database holds, so the save is refused rather than overwriting a change someone else made to the sites.
  const [stored, setStored] = useState<unknown>(() => version.sites ?? []);
  if (sites.length < 2) return null;
  const sum = sites.reduce((n, s) => n + (s.sample_size ?? 0), 0);

  const apply = async (weights: number[]) => {
    const shares = splitTotal(total, weights);
    const next = sites.map((s, i) => ({ ...s, sample_size: shares[i] }));
    setBusy(true);
    setMsg(null);
    const r = await saveProtocolSection(version.id, studyId, { sites: next }, { sites: stored });
    setBusy(false);
    if (r.error) { setMsg(r.error); return; }
    setStored(next);
    update({ sites: next });
    setMsg("Saved each site's planned sample size.");
  };

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="text-xs font-medium text-navy/85">Split across sites{sum ? ` (the sites now plan ${fmt(sum)})` : ""}</p>
      {sites.map((s, i) => (
        <div key={i} className="flex items-center justify-between gap-2 text-xs text-navy/75">
          <span className="min-w-0 truncate">{s.name || `Site ${i + 1}`}: {s.sample_size != null ? fmt(s.sample_size) : "not set"}</span>
          {!readOnly && (
            <input
              value={expected[i] ?? ""} inputMode="numeric" aria-label={`Expected eligible participants at ${s.name || `site ${i + 1}`}`}
              placeholder="Expected numbers"
              onChange={(e) => setExpected((x) => { const y = [...x]; y[i] = e.target.value.replace(/\D/g, ""); return y; })}
              className={`${control} w-32 shrink-0`}
            />
          )}
        </div>
      ))}
      {!readOnly && (
        <div className="flex flex-wrap gap-4 text-sm">
          <button type="button" disabled={busy} onClick={() => apply(sites.map(() => 1))} className="font-medium text-cobalt hover:underline disabled:opacity-50">Share equally</button>
          <button
            type="button" disabled={busy || !sites.some((_, i) => Number(expected[i]) > 0)}
            onClick={() => apply(sites.map((_, i) => Number(expected[i]) || 0))}
            className="font-medium text-cobalt hover:underline disabled:opacity-50"
          >
            Share by expected numbers
          </button>
        </div>
      )}
      {msg && <p role="status" className="text-xs text-navy/75">{msg}</p>}
    </div>
  );
}
