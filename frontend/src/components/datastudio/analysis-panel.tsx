"use client";

import { useMemo, useState } from "react";
import { Lock, Play, RotateCcw, Save, Wand2, X } from "lucide-react";
import { Button } from "@/components/ds";
import Link from "next/link";
import { CATEGORIES, METHODS, METHOD_BY_ID, type Field, type MethodDef } from "@/lib/datastudio/engine/registry";
import { TIER_LABEL, canUseMethod, upgradePrompt, type Tier } from "@/lib/datastudio/entitlements";
import { distinctPresent, fitsFilter, levelChoices, validateParams } from "@/lib/datastudio/engine/params";
import { suggest, type WizardAnswers } from "@/lib/datastudio/wizard";
import type { Dataset } from "@/lib/datastudio/types";
import { COMMON_METHODS } from "@/lib/datastudio/phone";
import type { RunLink } from "@/app/studies/[id]/data/actions";
import { Hint } from "@/components/ds/hint";
import { ADJUST_RULES, DEFAULT_CUTOFF, FACTOR_MEASURE, PER_COEFFICIENT, adjustedFor, isFactorTable, modelRoom, roomLine, ruleOf } from "@/lib/datastudio/engine/adjust";
import { analyseFactors } from "@/lib/datastudio/engine/factors";

export type RecentAnalysis = { id: string; title: string; method: string; config: Record<string, unknown> };

/** A planned analysis opened from the protocol: the method and inputs to start with, and the objective its result answers. */
export type AnalysisPreset = { method: string; params: Record<string, unknown>; objectiveRef: string | null; objectiveLabel: string; note: string; /** Set when the form was opened from another step's suggestion: says where it came from. */ from?: string };

export function AnalysisPanel({ dataset, tier, plan, canRun, unsaved = 0, saving = false, onSave, running, onRun, recent = [], preset, onClearPreset, roleDefaults, roles = null }: {
  dataset: Dataset; tier: Tier; plan?: string; canRun: boolean; running: boolean; onRun: (method: string, params: Record<string, unknown>, link?: RunLink) => void; recent?: RecentAnalysis[];
  /** Steps not saved yet. Analyses run on a saved version, so they wait until `onSave` has run. Without any, canRun false means read-only access. */
  unsaved?: number; saving?: boolean; onSave?: () => void;
  /** Starts the form on a planned analysis. The panel is keyed by the preset, so a new one starts fresh. */
  preset?: AnalysisPreset | null; onClearPreset?: () => void;
  /** Inputs to start a method with when nothing is filled in yet: the protocol's outcome, exposures and covariates. */
  roleDefaults?: (method: string) => Record<string, unknown>;
  /** The protocol's exposures and covariates among this dataset's columns, for "Adjust for" in a factors table. */
  roles?: { exposures: string[]; covariates: string[] } | null;
}) {
  const [method, setMethod] = useState<string>(preset?.method ?? "describe");
  const [params, setParams] = useState<Record<string, Record<string, unknown>>>(preset ? { [preset.method]: preset.params } : {});
  const [wizard, setWizard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const def = METHOD_BY_ID.get(method)!;
  // Role defaults keep only variables the field accepts, so a categorical outcome never lands in a numeric-only field.
  const defaultsFor = (m: string): Record<string, unknown> => {
    const d = roleDefaults?.(m) ?? {}, def = METHOD_BY_ID.get(m);
    const out: Record<string, unknown> = {};
    for (const f of def?.fields ?? []) {
      const v = d[f.key];
      if (v === undefined) continue;
      if (f.kind === "variable" && typeof v === "string" && !fitsFilter(dataset, v, f.filter)) out[f.key] = v;
      if (f.kind === "variables" && Array.isArray(v)) { const ok = (v as string[]).filter((x) => !fitsFilter(dataset, x, f.filter)); if (ok.length) out[f.key] = ok; }
    }
    return out;
  };
  const fromRoles = !params[method] && Object.keys(defaultsFor(method)).length > 0;
  const p = params[method] ?? defaultsFor(method);
  const set = (k: string, v: unknown) => { setError(null); setParams((s) => ({ ...s, [method]: { ...(s[method] ?? defaultsFor(method)), [k]: v } })); };
  const locked = (m: MethodDef) => !canUseMethod(tier, m.id);
  const list = METHODS.filter((m) => !query || `${m.label} ${m.summary} ${m.category}`.toLowerCase().includes(query.toLowerCase()));

  const pick = (id: string) => { setMethod(id); setError(null); };
  const again = recent.filter((a) => METHOD_BY_ID.has(a.method)).slice(0, 3);

  // The objective link of a planned analysis goes with its own method only; another method picked here is an ordinary analysis.
  const planned = preset && preset.method === method ? preset : null;
  // A factors table's adjusted set follows its rule: the protocol's set and "all" are worked out from the factors chosen now.
  const factorTable = isFactorTable(method);
  const ready = factorTable && ["protocol", "all"].includes(ruleOf(p)) ? { ...p, adjusted: adjustedFor(p, roles) } : p;
  const shown = (f: Field) => !(factorTable && ADJUST_KEYS.has(f.key));
  function run() {
    try { validateParams(method, ready, dataset); } catch (e) { setError((e as Error).message); return; }
    onRun(method, ready, planned ? { objectiveRef: planned.objectiveRef, ...(planned.note ? { why: planned.note } : {}) } : undefined);
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_1fr]">
      {/* Phones and tablets: run a recent analysis again, pick a common one, or choose from a menu, instead of scrolling the full list. */}
      <div className="space-y-3 lg:hidden">
        {again.length > 0 && (
          <div>
            <p className="type-eyebrow">Run again on the current version</p>
            <ul className="mt-1 space-y-1">
              {again.map((a) => (
                <li key={a.id}><button type="button" disabled={!canRun || running || locked(METHOD_BY_ID.get(a.method)!)} onClick={() => onRun(a.method, a.config, { replaces: a.id })}
                  className="flex w-full items-center gap-2 rounded-control border border-line px-3 py-2 text-left text-sm text-ink hover:border-primary disabled:opacity-50">
                  <RotateCcw className="h-4 w-4 flex-none text-primary" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{a.title}</span>
                </button></li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <p className="type-eyebrow">Common analyses</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {COMMON_METHODS.map((id) => { const m = METHOD_BY_ID.get(id); if (!m) return null; return (
              <button key={id} type="button" onClick={() => pick(id)} aria-pressed={method === id}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm ${method === id ? "border-primary bg-surface-soft text-primary-hover" : "border-line-strong text-ink-soft"}`}>
                {m.label}{locked(m) && <Lock className="h-3 w-3" aria-label={`Included in ${TIER_LABEL[m.tier]}`} />}
              </button>
            ); })}
          </div>
        </div>
        <div className="flex gap-2">
          <select value={method} onChange={(e) => pick(e.target.value)} aria-label="All methods" className="min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-3 py-2 text-sm">
            {CATEGORIES.map((cat) => (
              <optgroup key={cat} label={cat}>
                {METHODS.filter((m) => m.category === cat).map((m) => <option key={m.id} value={m.id}>{m.label}{locked(m) ? ` (${TIER_LABEL[m.tier]})` : ""}</option>)}
              </optgroup>
            ))}
          </select>
          <button type="button" onClick={() => setWizard(true)} className="inline-flex items-center gap-1 rounded-control border border-line-strong px-3 text-sm text-primary hover:border-primary" title="Help me choose a test"><Wand2 className="h-4 w-4" aria-hidden="true" />Guide</button>
        </div>
      </div>

      <nav aria-label="Statistical methods" className="hidden space-y-3 lg:block">
        <div className="flex gap-2">
          <input type="search" placeholder="Search methods" aria-label="Search methods" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 rounded-control border border-line-strong px-3 py-2 text-sm" />
          <button type="button" onClick={() => setWizard(true)} className="inline-flex items-center gap-1 rounded-control border border-line-strong px-3 text-sm text-primary hover:border-primary" title="Help me choose a test"><Wand2 className="h-4 w-4" aria-hidden="true" />Guide</button>
        </div>
        {CATEGORIES.map((cat) => {
          const items = list.filter((m) => m.category === cat);
          if (!items.length) return null;
          return (
            <div key={cat}>
              <p className="type-eyebrow px-1">{cat}</p>
              <ul className="mt-1 space-y-0.5">
                {items.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => { setMethod(m.id); setError(null); }} aria-current={method === m.id ? "true" : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-control px-2 py-1.5 text-left text-sm ${method === m.id ? "bg-surface-soft text-primary-hover" : "text-ink-soft hover:bg-hover"}`}>
                      <span>{m.label}</span>{locked(m) && <Lock className="h-3.5 w-3.5 flex-none text-ink-muted" aria-label={`Included in ${TIER_LABEL[m.tier]}`} />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>

      <section aria-labelledby="method-h" className="min-w-0 space-y-4" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); if (canRun && !locked(def) && !running) run(); } }}>
        {wizard && <Wizard onClose={() => setWizard(false)} onPick={(m) => { setMethod(m); setWizard(false); }} />}
        {planned && (
          <p className="flex items-start gap-2 rounded-control border border-info-line bg-info-bg px-2 py-1.5 text-sm text-info-ink">
            <span className="min-w-0 flex-1">{planned.from ? `${planned.from}. Check it before you run it.` : `Planned for ${planned.objectiveLabel}${planned.note ? `: ${planned.note}` : ""}. The result will be linked to this objective.`}</span>
            {onClearPreset && <button type="button" onClick={onClearPreset} aria-label="Stop using the planned analysis" className="flex-none"><X className="h-4 w-4" aria-hidden="true" /></button>}
          </p>
        )}
        <div>
          <h3 id="method-h" className="type-card">{def.label}</h3>
          <p className="type-support mt-1">{def.summary}</p>
          {locked(def) && <p className="mt-2 flex flex-wrap items-center gap-1 rounded-control bg-warning-bg px-2 py-1 text-sm text-warning-ink"><Lock className="h-3.5 w-3.5 flex-none" aria-hidden="true" /><span>{upgradePrompt(def, plan)}</span> <Link href="/pricing" className="font-medium underline">Compare plans</Link></p>}
        </div>
        {fromRoles && <p className="type-caption">Filled in from the outcome and exposures in your protocol. Change anything before running.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {def.fields.filter((f) => !f.more && shown(f)).map((f) => <FieldInput key={f.key} field={f} value={p[f.key]} params={p} dataset={dataset} onChange={(v) => set(f.key, v)} />)}
          {factorTable && <AdjustFor dataset={dataset} method={method} def={def} p={p} roles={roles} set={set} />}
        </div>
        {def.fields.some((f) => f.more) && (
          <details key={method} open={def.fields.some((f) => f.more && preset?.method === method && preset.params[f.key] !== undefined)} className="rounded-control border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">More options</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {def.fields.filter((f) => f.more && shown(f)).map((f) => <FieldInput key={f.key} field={f} value={p[f.key]} params={p} dataset={dataset} onChange={(v) => set(f.key, v)} />)}
            </div>
          </details>
        )}
        <details className="rounded-control border border-line bg-canvas p-3 text-sm">
          <summary className="cursor-pointer font-medium text-ink">Assumptions and what to check before trusting the result</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">{def.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
          <p className="mt-2 text-ink-muted">Missing data: rows with a missing value in any chosen variable are excluded (complete-case analysis); the result reports how many.</p>
        </details>
        {error && <p role="alert" className="rounded-control border border-danger-line bg-danger-bg p-2 text-sm text-danger-ink">{error}</p>}
        <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 bg-surface px-1 py-2 lg:static lg:py-0">
          <Button onClick={run} loading={running} disabled={!canRun || locked(def)} className="flex-1 sm:flex-none"><Play className="h-4 w-4" aria-hidden="true" />Run analysis</Button>
          {canRun ? <span className="type-caption hidden lg:inline">Ctrl+Enter</span>
            : unsaved > 0 ? <>
              <span className="type-support">Save your {unsaved === 1 ? "unsaved step" : `${unsaved} unsaved steps`} to run analyses.</span>
              {onSave && <Button variant="secondary" onClick={onSave} loading={saving}><Save className="h-4 w-4" aria-hidden="true" />Save version</Button>}
            </> : <span className="type-support">You have read-only access to this project.</span>}
        </div>
      </section>
    </div>
  );
}

const ADJUST_KEYS = new Set(["adjustRule", "adjusted", "cutoff"]);

/**
 * "Adjust for" in a factors table: how the adjusted set is chosen, the set it gives now, and how much room the data give that model,
 * counted before anything runs. The crude p-value rule reads the crude results, worked out here the way the analysis will.
 */
function AdjustFor({ dataset, method, def, p, roles, set }: { dataset: Dataset; method: string; def: MethodDef; p: Record<string, unknown>; roles: { exposures: string[]; covariates: string[] } | null; set: (k: string, v: unknown) => void }) {
  const rule = ruleOf(p), measure = FACTOR_MEASURE[method], cut = (p.cutoff as number | undefined) ?? DEFAULT_CUTOFF;
  const field = (k: string) => def.fields.find((f) => f.key === k)!;
  const label = (n: string) => dataset.variables.find((v) => v.name === n)?.label?.trim() || n;
  const factors = useMemo(() => (p.factors as string[] | undefined) ?? [], [p.factors]);
  const byP = useMemo(() => {
    if (rule !== "p" || !p.outcome || !factors.length) return null;
    try {
      const r = analyseFactors(dataset, { outcome: p.outcome as string, time: p.time as string | undefined, measure, event: p.event as string | undefined, factors, adjusted: [], categorical: p.asCategorical as string[] | undefined, references: p.references as Record<string, string> | undefined, conf: 0.95 });
      return r.factors.filter((f) => !f.problem && f.test && f.test.p < cut).map((f) => f.name);
    } catch { return null; }
  }, [rule, dataset, measure, cut, factors, p.outcome, p.time, p.event, p.asCategorical, p.references]);
  const chosen = useMemo(() => (rule === "p" ? byP ?? [] : adjustedFor(p, roles)), [rule, byP, p, roles]);
  const room = useMemo(() => modelRoom(dataset, p, measure, chosen), [dataset, p, measure, chosen]);
  const options = ADJUST_RULES.filter((o) => o.value !== "protocol" || roles || rule === "protocol");
  return (
    <div className="space-y-2 sm:col-span-2">
      <label className="block"><span className="type-label">Adjust for</span>
        <select value={rule} onChange={(e) => set("adjustRule", e.target.value)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm">
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {rule === "pick" && <FieldInput field={{ ...field("adjusted"), label: "Factors in the adjusted model" }} value={p.adjusted} params={p} dataset={dataset} onChange={(v) => set("adjusted", v)} />}
      {rule === "p" && (
        <label className="block max-w-40"><span className="type-label">Crude p-value below</span>
          <input type="number" step="any" min={0} max={1} value={(p.cutoff as number | undefined) ?? ""} placeholder={String(DEFAULT_CUTOFF)} onChange={(e) => set("cutoff", e.target.value === "" ? undefined : Number(e.target.value))} className="mt-1 w-full rounded-control border border-line-strong px-3 py-2 text-sm" />
        </label>
      )}
      {rule !== "pick" && factors.length > 0 && <p className="type-support">{chosen.length ? `Adjusting for ${chosen.map(label).join(", ")}.` : rule === "p" && byP ? "No factor is below the cut-off now, so only crude estimates will be shown." : "Nothing to adjust for yet."}</p>}
      {room && <p className={room.per < PER_COEFFICIENT ? "rounded-control bg-warning-bg px-2 py-1 text-sm text-warning-ink" : "type-caption"}>{roomLine(room, measure)}</p>}
      <Hint label="About adjusting">
        <p>Choosing the confounders in the protocol, before seeing the data, is the stronger practice. A crude p-value screen can drop a real confounder. Each category factor takes one coefficient for each category after the first, and a model needs about 10 events for each coefficient. The result records the rule, so the methods text can say how the factors were chosen.</p>
      </Hint>
    </div>
  );
}

function VariableSelect({ dataset, field, value, onChange, multiple, only }: { dataset: Dataset; field: Field; value: unknown; onChange: (v: unknown) => void; multiple?: boolean; only?: string[] }) {
  const [q, setQ] = useState("");
  const fitting = useMemo(() => dataset.variables.filter((v) => !fitsFilter(dataset, v.name, field.filter)), [dataset, field.filter]);
  const options = only ? fitting.filter((v) => only.includes(v.name)) : fitting;
  if (!multiple) {
    return (
      <select value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || undefined)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm">
        <option value="">{field.required ? "Choose…" : "None"}</option>
        {options.map((v) => <option key={v.name} value={v.name}>{v.name}{v.label ? ` (${v.label})` : ""}</option>)}
      </select>
    );
  }
  if (only && !options.length) return <p className="type-caption mt-1">{only.length ? "None of the chosen variables fit." : "Choose the variables above first."}</p>;
  const sel = ((value as string[]) ?? []).filter((x) => !only || only.includes(x));
  const shown = options.filter((v) => !q || `${v.name} ${v.label ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mt-1 rounded-control border border-line-strong bg-surface">
      {sel.length > 0 && <div className="flex flex-wrap gap-1 border-b border-line p-1.5">{sel.map((s) => <span key={s} className="inline-flex items-center gap-1 rounded bg-surface-soft px-1.5 py-0.5 text-xs text-ink">{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => onChange(sel.filter((x) => x !== s))}><X className="h-3 w-3" aria-hidden="true" /></button></span>)}</div>}
      {(!only || options.length > 8) && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search variables" aria-label={`Search ${field.label}`} className="w-full border-0 border-b border-line px-2 py-1 text-sm" />}
      <ul className="max-h-36 overflow-y-auto p-1">
        {shown.map((v) => (
          <li key={v.name}><label className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-hover"><input type="checkbox" checked={sel.includes(v.name)} onChange={(e) => onChange(e.target.checked ? [...sel, v.name] : sel.filter((x) => x !== v.name))} />{v.name}{v.label && <span className="truncate text-ink-muted">{v.label}</span>}</label></li>
        ))}
        {!shown.length && <li className="px-1 text-xs text-ink-muted">No suitable variables.</li>}
      </ul>
    </div>
  );
}

function FieldInput({ field, value, params, dataset, onChange }: { field: Field; value: unknown; params: Record<string, unknown>; dataset: Dataset; onChange: (v: unknown) => void }) {
  const wide = field.kind === "variables" || field.kind === "pairs" || field.kind === "levels";
  const label = <span className="type-label">{field.label}{field.required && <span className="text-danger-ink"> *</span>}</span>;
  let input: React.ReactNode;
  switch (field.kind) {
    case "variable": input = <VariableSelect dataset={dataset} field={field} value={value} onChange={onChange} />; break;
    case "variables": input = <VariableSelect dataset={dataset} field={field} value={value} onChange={onChange} multiple only={field.within ? (params[field.within] as string[]) ?? [] : undefined} />; break;
    case "level": {
      const parent = params[field.levelOf!] as string | undefined;
      const v = dataset.variables.find((x) => x.name === parent);
      const lv = parent ? distinctPresent(dataset, parent, 60).sort() : [];
      input = <select disabled={!parent} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || undefined)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm disabled:bg-disabled-bg"><option value="">{parent ? "Default" : "Choose the variable first"}</option>{lv.map((l) => <option key={l} value={l}>{v?.valueLabels?.[l] ? `${l} = ${v.valueLabels[l]}` : l}</option>)}</select>;
      break;
    }
    case "levels": {
      const choices = levelChoices(dataset, field, params), chosen = (value as Record<string, string>) ?? {};
      if (!choices.length) return null;
      input = (
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {choices.map(({ name, values }) => { const v = dataset.variables.find((x) => x.name === name); return (
            <label key={name} className="block min-w-0 text-sm text-ink-soft"><span className="block truncate">{v?.label || name}</span>
              <select value={chosen[name] ?? ""} onChange={(e) => { const next = { ...chosen }; if (e.target.value) next[name] = e.target.value; else delete next[name]; onChange(Object.keys(next).length ? next : undefined); }} className="mt-0.5 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm text-ink">
                <option value="">{field.takes === "unclear" ? "Choose…" : `${v?.valueLabels?.[values[0]] ?? values[0]} (first)`}</option>
                {values.map((l) => <option key={l} value={l}>{v?.valueLabels?.[l] ? `${l} = ${v.valueLabels[l]}` : l}</option>)}
              </select>
            </label>
          ); })}
        </div>
      );
      break;
    }
    case "number": input = <input type="number" step="any" value={(value as number | undefined) ?? (field.default as number | undefined) ?? ""} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} className="mt-1 w-full rounded-control border border-line-strong px-3 py-2 text-sm" />; break;
    case "select": input = <select value={(value as string) ?? (field.default as string)} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm">{field.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>; break;
    case "boolean": return <label className="flex items-center gap-2 self-end pb-2 text-sm text-ink"><input type="checkbox" checked={value === undefined ? !!field.default : !!value} onChange={(e) => onChange(e.target.checked)} />{field.label}</label>;
    case "pairs": {
      const preds = (params.predictors as string[]) ?? [];
      const pairs = (value as [string, string][]) ?? [];
      const all: [string, string][] = [];
      for (let i = 0; i < preds.length; i++) for (let j = i + 1; j < preds.length; j++) all.push([preds[i], preds[j]]);
      input = all.length ? (
        <div className="mt-1 flex flex-wrap gap-2">{all.map(([a, b]) => { const on = pairs.some((x) => x[0] === a && x[1] === b); return <label key={`${a}-${b}`} className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? [...pairs, [a, b]] : pairs.filter((x) => !(x[0] === a && x[1] === b)))} />{a} × {b}</label>; })}</div>
      ) : <p className="type-caption mt-1">Choose two or more predictors to add interactions.</p>;
      break;
    }
  }
  // A <label> may wrap only one control, so multi-control fields are a labelled group instead.
  const gid = `f-${field.key}`;
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      {wide ? <div role="group" aria-labelledby={gid}><span id={gid}>{label}</span>{input}</div> : <label className="block">{label}{input}</label>}
      {field.help && <p className="type-caption mt-1">{field.help}</p>}
    </div>
  );
}

function Wizard({ onClose, onPick }: { onClose: () => void; onPick: (m: string) => void }) {
  const [a, setA] = useState<WizardAnswers>({ objective: "compare", outcome: "continuous", groups: 2, paired: false, clustered: false, normal: "unsure", design: "cross_sectional" });
  const s = suggest(a);
  const sel = (k: keyof WizardAnswers, opts: [string, string][], lab: string) => (
    <label className="type-label">{lab}<select value={String(a[k] ?? "")} onChange={(e) => setA({ ...a, [k]: k === "groups" ? Number(e.target.value) : e.target.value === "true" ? true : e.target.value === "false" ? false : e.target.value })} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm">{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  );
  return (
    <div role="dialog" aria-label="Choose a statistical test" className="rounded-card border border-info-line bg-info-bg p-4">
      <div className="flex items-start justify-between"><h3 className="type-card">Which test fits my question?</h3><button type="button" onClick={onClose} aria-label="Close"><X className="h-4 w-4" aria-hidden="true" /></button></div>
      <p className="type-support mt-1">Answer from your study design.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {sel("objective", [["describe", "Describe data"], ["compare", "Compare groups or conditions"], ["relate", "Measure association"], ["predict", "Model or predict an outcome"], ["agreement", "Agreement or reliability"], ["diagnostic", "Evaluate a diagnostic test"], ["survival", "Time to an event"]], "Objective")}
        {sel("outcome", [["continuous", "Continuous (measurement)"], ["ordinal", "Ordinal (ranked categories)"], ["binary", "Binary (yes/no)"], ["nominal", "Several categories"], ["count", "Count"], ["time_to_event", "Time to event"]], "Outcome type")}
        {sel("groups", [["1", "One group"], ["2", "Two"], ["3", "Three or more"]], "Groups or conditions")}
        {sel("paired", [["false", "Independent (different people)"], ["true", "Paired or repeated (same people)"]], "Observations")}
        {sel("clustered", [["false", "No"], ["true", "Yes (clinics, households, many visits)"]], "Clustered data?")}
        {sel("normal", [["unsure", "Not sure"], ["yes", "Roughly normal"], ["no", "Skewed or outliers"]], "Distribution")}
        {sel("design", [["cross_sectional", "Cross-sectional"], ["cohort", "Cohort"], ["case_control", "Case-control"], ["rct", "Randomised trial"], ["other", "Other"]], "Study design")}
        {sel("confounders", [["false", "No"], ["true", "Yes"]], "Adjust for confounders?")}
        {sel("factorial", [["false", "One"], ["true", "Two or more (factorial design)"]], "Grouping factors")}
      </div>
      <ul className="mt-4 space-y-2">
        {s.map((x, i) => (
          <li key={i} className={`rounded-control border bg-surface p-3 text-sm ${x.primary ? "border-primary" : "border-line"}`}>
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium text-ink">{x.primary && <span className="mr-1 text-xs font-semibold text-primary">Suggested</span>}{x.label}</p>
              {x.method && <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => onPick(x.method!)}>Use this</button>}
            </div>
            <p className="mt-1 text-ink-soft">{x.why}</p>
            {x.caveats.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-ink-muted">{x.caveats.map((c, k) => <li key={k}>{c}</li>)}</ul>}
          </li>
        ))}
      </ul>
      <Hint className="mt-3" label="About these suggestions"><p>You can override any suggestion; the analysis form lists the assumptions to check.</p></Hint>
    </div>
  );
}
