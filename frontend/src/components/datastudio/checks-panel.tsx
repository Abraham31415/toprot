"use client";

import { Fragment, useMemo, useState } from "react";
import { CheckCircle2, Plus, Trash2, XCircle } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { saveChecks } from "@/app/studies/[id]/data/actions";
import { duplicateGroups, runCheck, suggestedChecks, type CheckRule, type SkipRule } from "@/lib/datastudio/checks";
import type { Operation } from "@/lib/datastudio/transform";
import { nRows, type Dataset } from "@/lib/datastudio/types";

/**
 * Data checks: rules the data should meet (saved with the dataset), suggestions from valid ranges and the form's skip logic, and
 * records that share an ID. Every problem leads to its rows in the data grid; duplicates can be settled here by keeping one record.
 */
export function ChecksPanel({ studyId, datasetId, dataset, initial, skips, canWrite, editable, onShowRows, onOps }: {
  studyId: string; datasetId: string; dataset: Dataset; initial: CheckRule[]; skips: SkipRule[]; canWrite: boolean; editable: boolean;
  onShowRows: (label: string, rows: number[]) => void; onOps: (ops: Operation[]) => void;
}) {
  const [rules, setRules] = useState(initial);
  const [name, setName] = useState("");
  const [expr, setExpr] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const results = useMemo(() => rules.map((r) => runCheck(dataset, r)), [rules, dataset]);
  const suggestions = useMemo(() => suggestedChecks(dataset, skips, rules), [dataset, skips, rules]);
  const suggestionResults = useMemo(() => suggestions.map((r) => runCheck(dataset, r)), [suggestions, dataset]);

  async function store(next: CheckRule[]) {
    setSaving(true); setError(null);
    const r = await saveChecks(studyId, datasetId, next);
    setSaving(false);
    if (!r.ok) { setError(r.error); return false; }
    setRules(r.data); return true;
  }
  async function add() {
    const rule: CheckRule = { id: `user:${Date.now().toString(36)}`, name: name.trim() || expr.trim(), expr: expr.trim(), source: "user" };
    const test = runCheck(dataset, rule);
    if (test.error) { setError(test.error); return; }
    if (await store([...rules, rule])) { setName(""); setExpr(""); }
  }

  const row = (res: ReturnType<typeof runCheck>, actions: React.ReactNode) => (
    <li key={res.rule.id} className="flex flex-wrap items-start gap-2 px-3 py-2 text-sm">
      {res.error ? <XCircle className="mt-0.5 h-4 w-4 flex-none text-danger-ink" aria-hidden="true" /> : res.failing.length ? <XCircle className="mt-0.5 h-4 w-4 flex-none text-warning-ink" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-success-ink" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="text-ink">{res.rule.name}</p>
        <p className="type-caption break-all font-mono">{res.rule.expr}</p>
        <p className="type-caption">{res.error ? res.error : res.failing.length ? `${res.failing.length} row${res.failing.length === 1 ? "" : "s"} break this` : "Every row passes"}{res.unknown ? `; ${res.unknown} could not be checked (missing values)` : ""}</p>
      </div>
      {res.failing.length > 0 && <button type="button" onClick={() => onShowRows(res.rule.name, res.failing)} className="text-xs text-primary hover:underline">Show rows</button>}
      {actions}
    </li>
  );

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="type-card">Checks</h3>
        <Hint>
          <p>Write what should be true for every row, for example <code>discharge_date &gt;= admission_date</code> or <code>not (sex == &quot;M&quot; and pregnant == 1)</code>. Missing codes count as missing.</p>
          <p>Checks are kept with the dataset, so each new version is checked the same way. They change no data.</p>
        </Hint>
        {error && <p role="alert" className="rounded-control border border-danger-line bg-danger-bg p-2 text-sm text-danger-ink">{error}</p>}
        {rules.length > 0 && (
          <ul className="divide-y divide-line rounded-control border border-line bg-surface">
            {results.map((res) => row(res, canWrite && <button type="button" aria-label={`Remove check ${res.rule.name}`} disabled={saving} onClick={() => void store(rules.filter((r) => r.id !== res.rule.id))} className="text-ink-muted hover:text-danger-ink"><Trash2 className="h-4 w-4" /></button>))}
          </ul>
        )}
        {canWrite && (
          <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
            <label className="type-label">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="Discharge after admission" className="mt-1 w-full rounded-control border border-line-strong px-2 py-1.5 text-sm" /></label>
            <label className="type-label">Should be true<input value={expr} onChange={(e) => setExpr(e.target.value)} maxLength={2000} placeholder="discharge_date >= admission_date" className="mt-1 w-full rounded-control border border-line-strong px-2 py-1.5 font-mono text-sm" /></label>
            <button type="button" disabled={!expr.trim() || saving} onClick={() => void add()} className="inline-flex items-center justify-center gap-1 rounded-control border border-line-strong px-3 py-2 text-sm text-primary disabled:opacity-50"><Plus className="h-4 w-4" aria-hidden="true" />Add check</button>
          </div>
        )}
      </section>

      {suggestions.length > 0 && (
        <section className="space-y-2">
          <h3 className="type-card">Suggested checks</h3>
          <p className="type-caption">From the valid ranges of variables{skips.length ? " and the form's skip logic" : ""}.</p>
          <ul className="divide-y divide-line rounded-control border border-line bg-surface">
            {suggestionResults.map((res) => row(res, canWrite && <button type="button" disabled={saving} onClick={() => void store([...rules, res.rule])} className="text-xs text-primary hover:underline">Keep</button>))}
          </ul>
        </section>
      )}

      <Duplicates dataset={dataset} editable={editable} onShowRows={onShowRows} onOps={onOps} />
    </div>
  );
}

/** Records that share an ID, side by side with the values that differ, to keep one and remove the others. */
function Duplicates({ dataset, editable, onShowRows, onOps }: { dataset: Dataset; editable: boolean; onShowRows: (label: string, rows: number[]) => void; onOps: (ops: Operation[]) => void }) {
  const idGuess = dataset.variables.find((v) => v.role === "id")?.name ?? "";
  const [id, setId] = useState(idGuess);
  const groups = useMemo(() => (id ? duplicateGroups(dataset, id) : []), [dataset, id]);
  const [open, setOpen] = useState<string | null>(null);
  const shown = groups.slice(0, 50);
  const cell = (i: number, name: string) => { const j = dataset.variables.findIndex((v) => v.name === name); const c = dataset.columns[j][i]; return c === null ? "blank" : String(c); };
  return (
    <section className="space-y-2">
      <h3 className="type-card">Records that share an ID</h3>
      <label className="type-label block max-w-xs">ID variable
        <select value={id} onChange={(e) => { setId(e.target.value); setOpen(null); }} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm">
          <option value="">Choose…</option>
          {dataset.variables.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
        </select>
      </label>
      {id && !groups.length && <p className="type-caption">Every {id} is different.</p>}
      {groups.length > 0 && (
        <>
          <p className="type-caption">{groups.length} ID{groups.length === 1 ? "" : "s"} appear on more than one row. <button type="button" className="text-primary hover:underline" onClick={() => onShowRows(`Shared ${id}`, groups.flatMap((g) => g.rows))}>Show all rows</button></p>
          <ul className="space-y-2">
            {shown.map((g) => (
              <li key={g.key} className="rounded-control border border-line bg-surface p-2 text-sm">
                <button type="button" onClick={() => setOpen(open === g.key ? null : g.key)} className="flex w-full items-center justify-between gap-2 text-left">
                  <span className="text-ink">{id} {g.key}: {g.rows.length} rows</span>
                  <span className="type-caption">{g.differing.length ? `${g.differing.length} variable${g.differing.length === 1 ? "" : "s"} differ` : "Identical"}</span>
                </button>
                {open === g.key && (
                  <div className="mt-2 space-y-2">
                    {g.rows.map((i) => (
                      <div key={i} className="rounded-control border border-line p-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-ink">Row {i + 1}</span>
                          {editable && <button type="button" onClick={() => onOps([{ op: "delete_rows", rows: g.rows.filter((r) => r !== i) }])} className="text-xs text-primary hover:underline">Keep this one, remove the others</button>}
                        </div>
                        {g.differing.length > 0 && <dl className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 text-xs">{g.differing.slice(0, 12).map((n) => <Fragment key={n}><dt className="truncate text-ink-muted">{n}</dt><dd className="truncate text-ink">{cell(i, n)}</dd></Fragment>)}</dl>}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {groups.length > shown.length && <p className="type-caption">Showing the first {shown.length}.</p>}
          {nRows(dataset) > 0 && editable && <p className="type-caption">Removing rows is a step you can undo until you save.</p>}
        </>
      )}
    </section>
  );
}
