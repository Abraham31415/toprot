"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertCircle, ArrowUp, CheckCircle2, X } from "lucide-react";
import { AiLabel } from "@/components/ai";
import { Button } from "@/components/ds";
import { listCodebooks, saveChecks } from "@/app/studies/[id]/data/actions";
import { labelOps, type Codebook } from "@/lib/datastudio/codebook";
import type { PlannedItem } from "@/lib/datastudio/planned";
import { readiness, type Fix, type Roles } from "@/lib/datastudio/prepare/ready";
import type { ObjectiveOption } from "@/lib/protocol/objective-links";
import { runCheck, type CheckRule } from "@/lib/datastudio/checks";
import { build, draftName, EYE_RESULTS, eyeDrafts, SMALL, withName, worseIsHigher, type BuildResult, type Built, type Draft, type EyeResult, type Group, type Part } from "@/lib/datastudio/prepare/build";
import { asFinding, countOf, describeColumns, rowUnit, type ColumnInfo } from "@/lib/datastudio/prepare/columns";
import { eyePairs, type EyePair } from "@/lib/datastudio/prepare/eyes";
import { compareProtocol } from "@/lib/datastudio/prepare/rules";
import type { Nearest } from "@/lib/datastudio/prepare/plan";
import type { Operation } from "@/lib/datastudio/transform";
import { nRows, type Dataset } from "@/lib/datastudio/types";
import type { ProtocolVarsProp } from "./protocol-links";

// The cards of the "Prepare with AI" panel: one for each proposed step, and one each for both eyes, checks and the protocol. Every
// number comes from lib/datastudio/prepare, which runs the step on a copy of the data shown.

const fmt = (n: number) => n.toLocaleString("en-GB");
const few = (x: number) => String(+x.toPrecision(6));
const card = "space-y-3 rounded-control border border-line bg-surface p-3";
const link = "text-xs text-primary hover:underline";
const box = "rounded border border-line-strong bg-surface px-2 py-1 text-sm";
const many = (n: number, one: string, more = `${one}s`) => `${fmt(n)} ${n === 1 ? one : more}`;

export const Warn = ({ children }: { children: ReactNode }) => <p className="rounded-control border border-warning-line bg-warning-bg px-2 py-1.5 text-xs text-warning-ink">{children}</p>;
const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-control border border-danger-line bg-danger-bg px-2 py-1.5 text-xs text-danger-ink">{children}</p>;
const upper = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** What a step makes, counted. */
function Counts({ built }: { built: Built }) {
  const total = built.counts.reduce((s, c) => s + c.n, 0), x = built.numbers;
  return (
    <>
      {built.counts.length > 0 && (
        <table className="w-full text-sm">
          <thead className="sr-only"><tr><th>Answer</th><th>{upper(built.unit.many)}</th></tr></thead>
          <tbody>{built.counts.map((c) => (
            <tr key={c.label}><td className="py-0.5 pr-2 text-ink">{c.label}</td>
              <td className="w-24 py-0.5" aria-hidden="true"><span className="block h-1.5 rounded-full bg-surface-soft"><span className="block h-1.5 rounded-full bg-primary" style={{ width: `${total ? (100 * c.n) / total : 0}%` }} /></span></td>
              <td className="py-0.5 pl-2 text-right tabular-nums text-ink">{fmt(c.n)}</td></tr>
          ))}</tbody>
        </table>
      )}
      {x && <p className="text-sm text-ink">{countOf(x.n, built.unit)} with a value, from {few(x.min)} to {few(x.max)}, median {few(x.median)}. {fmt(x.missing)} blank.</p>}
      {built.counts.length > 0 && <p className="type-caption">{built.unit.one === "eye" ? "Counts are eyes, not patients." : `Counts are ${built.unit.many}.`}</p>}
    </>
  );
}

// --- One proposed step ------------------------------------------------------------------------------------------------------------------

export type Item = { id: string; draft: Draft; ai: boolean; /** The columns it made, once added. */ added?: string[] };

export function StepCard({ item, result, waits, dataset, onChange, onAdd, onLeave, onShowRows, onShowColumn }: {
  item: Item; result: BuildResult; /** It uses a column from a step above that is not added yet. */ waits: boolean; dataset: Dataset;
  onChange: (d: Draft) => void; onAdd: (b: Built) => void; onLeave: () => void; onShowRows: (label: string, rows: number[]) => void; onShowColumn: (name: string) => void;
}) {
  const { draft } = item;
  // Undoing the step in the bar above brings the card back.
  if (item.added?.every((n) => dataset.variables.some((v) => v.name === n))) {
    return (
      <div className="flex items-center gap-2 rounded-control border border-success-line bg-success-bg px-3 py-2 text-sm text-success-ink">
        <CheckCircle2 className="h-4 w-4 flex-none" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{item.added.join(", ")} added</span>
        <button type="button" onClick={() => onShowColumn(item.added![0])} className="flex-none text-xs font-medium underline">Show in the data</button>
      </div>
    );
  }
  const built = result.ok ? result.built : null, askBlank = !result.ok && result.ask === "blank";
  const named = !(draft.kind === "other" && draft.op.op === "split_multi");
  return (
    <section className={card} aria-label={`New column ${draftName(draft)}`}>
      <div className="flex items-start gap-2">
        {named ? <label className="type-label min-w-0 flex-1">New column<input value={draftName(draft)} maxLength={64} onChange={(e) => onChange(withName(draft, e.target.value))} className={`mt-1 w-full font-mono ${box}`} /></label>
          : <p className="min-w-0 flex-1 text-sm font-medium text-ink">New columns</p>}
        {item.ai && <AiLabel note="AI chose the columns, groups or formula. ToProt calculated the numbers from your data." />}
      </div>
      {"parts" in draft && <PartsEditor draft={draft} dataset={dataset} onChange={onChange} asking={askBlank} />}
      {draft.kind === "first" && <ColumnOrder draft={draft} dataset={dataset} onChange={onChange} />}
      {draft.kind === "group" && <GroupEditor draft={draft} dataset={dataset} onChange={onChange} open={!item.ai} />}
      {built && (
        <>
          <ul className="space-y-0.5 text-sm text-ink-soft">{built.said.slice("parts" in draft ? 1 : 0).map((s, i) => <li key={i}>{s}</li>)}</ul>
          <Counts built={built} />
          {built.parts && draft.kind !== "any" && draft.kind !== "composite" && draft.kind !== "count" && (
            <ul className="space-y-0.5 text-xs text-ink-soft">{built.parts.map((p) => <li key={p.label} className="flex justify-between gap-2"><span className="min-w-0 truncate">{draft.kind === "first" ? `From ${p.label}` : p.label}</span><span className="tabular-nums">{fmt(p.n)}</span></li>)}</ul>
          )}
          {built.warnings.map((w, i) => <Warn key={i}>{w}</Warn>)}
          {built.rows && <button type="button" className={link} onClick={() => onShowRows(built.rows!.label, built.rows!.rows)}>Show {many(built.rows.rows.length, "row")}</button>}
          {built.op.op === "compute" && <details className="text-xs text-ink-muted"><summary className="cursor-pointer">Formula</summary><code className="mt-1 block break-all rounded bg-canvas p-2 text-ink">{built.op.expr}</code></details>}
        </>
      )}
      {!result.ok && !askBlank && <Problem>{result.error}</Problem>}
      {waits && <p className="type-caption">Add the step above first. This one uses its column.</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={!built || waits} onClick={() => built && onAdd(built)}>{built && built.names.length > 1 ? `Add ${built.names.length} columns` : "Add column"}</Button>
        <Button size="sm" variant="secondary" onClick={onLeave}>Leave out</Button>
      </div>
    </section>
  );
}

const yesCount = (c: ColumnInfo) => c.answers.reduce((s, a) => s + (c.yesNo!.yes.includes(a.value) ? a.count : 0), 0);

type Finding = Extract<Part, { column: string }> & { no: string[] };
const READ = [["yes", "Yes"], ["no", "No"], ["unknown", "Not known"]] as const;

/** One examination column: the answers that count as yes, and a way to change what each answer means. */
function FindingRow({ c, part, on, both, onTick, onRead }: { c: ColumnInfo; part: Finding; on: boolean; /** The other eye's column, which changes with this one. */ both: string | null; onTick: (on: boolean) => void; onRead: (value: string, as: (typeof READ)[number][0]) => void }) {
  const r = asFinding(c, part.no, part.unknown ?? [])?.yesNo, say = (x: string) => c.variable.valueLabels?.[x] ?? x;
  if (!r) return null;
  const n = c.answers.reduce((s, a) => s + (r.yes.includes(a.value) ? a.count : 0), 0);
  return (
    <li className="py-0.5">
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={on} onChange={(e) => onTick(e.target.checked)} />
        <span className="min-w-0 flex-1 break-words text-ink">{c.label}{c.label !== c.name && <span className="type-caption"> {c.name}</span>}</span>
        <span className="flex-none text-right text-xs tabular-nums text-ink-soft">{fmt(n)} yes{c.blank ? <span className="block text-ink-muted">{fmt(c.blank)} blank</span> : null}</span></label>
      <details className="ml-5 text-xs text-ink-soft"><summary className="cursor-pointer break-words">{r.yes.length ? `Yes: ${r.yes.map(say).join(", ")}` : "No answer counts as yes"}</summary>
        {both && <p className="mt-1 text-ink-muted">A change here also applies to {both}.</p>}
        <ul className="mt-1 space-y-1">{c.answers.map((a) => (
          <li key={a.value} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-words text-ink">{say(a.value)} <span className="text-ink-muted">({fmt(a.count)})</span></span>
            <select aria-label={`${say(a.value)} in ${c.name}`} value={r.no.includes(a.value) ? "no" : r.unknown.includes(a.value) ? "unknown" : "yes"} onChange={(e) => onRead(a.value, e.target.value as (typeof READ)[number][0])} className="rounded border border-line-strong bg-surface px-1 py-0.5 text-xs">{READ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></li>
        ))}</ul></details>
    </li>
  );
}

/** Which yes/no columns count, with how many have each, and what a blank means. */
function PartsEditor({ draft, dataset, onChange, asking }: { draft: Extract<Draft, { parts: unknown }>; dataset: Dataset; onChange: (d: Draft) => void; asking: boolean }) {
  // The columns first proposed stay on top when they are unticked, and proposed conditions can be ticked again.
  const [first, setFirst] = useState(draft.parts);
  const [all, setAll] = useState(draft.parts.length < 2);
  const [find, setFind] = useState("");
  const options = describeColumns(dataset).filter((c) => c.kind === "yesno" && c.name !== draft.name);
  const inDraft = (name: string) => draft.parts.some((p) => "column" in p && p.column === name);
  const top = options.filter((c) => first.some((p) => "column" in p && p.column === c.name) || (!all && inDraft(c.name)));
  const q = find.trim().toLowerCase(), rest = options.filter((c) => !top.includes(c) && (!q || `${c.name} ${c.label}`.toLowerCase().includes(q)));
  const setParts = (parts: typeof draft.parts) => onChange({ ...draft, parts });
  const unit = rowUnit(dataset).many;
  const info = new Map(describeColumns(dataset).map((c) => [c.name, c]));
  const findings = first.filter((p): p is Finding => "column" in p && !!p.no);
  const pairs = useMemo(() => new Map(eyePairs(dataset).flatMap((p) => [[p.right, p.left], [p.left, p.right]])), [dataset]);
  const other = (name: string) => { const o = pairs.get(name); return o && findings.some((f) => f.column === o) ? o : null; };
  /** Reads an answer another way, in both eyes when both are listed, whether or not the column is ticked now. */
  const readAs = (name: string, value: string, as: (typeof READ)[number][0]) => {
    const to = <P extends Part>(p: P): P => {
      if (!("column" in p) || !p.no || (p.column !== name && p.column !== other(name)) || !info.get(p.column)?.answers.some((a) => a.value === value)) return p;
      const no = p.no.filter((x) => x !== value), unknown = (p.unknown ?? []).filter((x) => x !== value);
      return { ...p, no: as === "no" ? [...no, value] : no, unknown: as === "unknown" ? [...unknown, value] : unknown };
    };
    setFirst(first.map(to)); setParts(draft.parts.map(to));
  };
  const row = (c: ColumnInfo) => (
    <li key={c.name}><label className="flex items-start gap-2 py-0.5 text-sm"><input type="checkbox" className="mt-1" checked={inDraft(c.name)} onChange={(e) => setParts(e.target.checked ? [...draft.parts, { column: c.name }] : draft.parts.filter((p) => !("column" in p && p.column === c.name)))} />
      <span className="min-w-0 flex-1 break-words text-ink">{c.label}{c.label !== c.name && <span className="type-caption"> {c.name}</span>}</span>
      <span className="flex-none text-right text-xs tabular-nums text-ink-soft">{fmt(yesCount(c))} yes{c.blank ? <span className="block text-ink-muted">{fmt(c.blank)} blank</span> : null}</span></label></li>
  );
  return (
    <fieldset className="space-y-2">
      <legend className="type-label">{draft.kind === "count" ? "Count these" : "Yes when any of these is yes"}</legend>
      {!options.length && !findings.length && <p className="text-sm text-ink-soft">This dataset has no yes/no columns. Columns coded 1 and 2 need labels first, so it is clear which one means yes. Add them in Variables.</p>}
      <ul>
        {top.map(row)}
        {findings.map((f) => { const c = info.get(f.column); return c && (
          <FindingRow key={f.column} c={c} part={f} on={inDraft(f.column)} both={other(f.column)} onTick={(on) => setParts(on ? [...draft.parts, f] : draft.parts.filter((p) => !("column" in p && p.column === f.column)))} onRead={(value, as) => readAs(f.column, value, as)} />
        ); })}
        {first.map((p, i) => "expr" in p && (
          <li key={`x${i}`}><label className="flex items-start gap-2 py-0.5 text-sm"><input type="checkbox" className="mt-1" checked={draft.parts.includes(p)} onChange={(e) => setParts(e.target.checked ? [...draft.parts, p] : draft.parts.filter((x) => x !== p))} /><span className="text-ink">{p.label || p.expr}</span></label></li>
        ))}
      </ul>
      {all ? rest.length + find.length > 0 && (
        <div className="space-y-1">
          {options.length > 12 && <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a column" aria-label="Find a column" className={`w-full ${box}`} />}
          <ul className="max-h-56 overflow-y-auto rounded-control border border-line px-2 py-1">{rest.map(row)}</ul>
        </div>
      ) : rest.length > 0 && <button type="button" className={link} onClick={() => setAll(true)}>Add other columns ({rest.length})</button>}
      {(asking || draft.blank) && (
        <fieldset className="rounded-control border border-info-line bg-info-bg p-2 text-sm text-info-ink">
          <legend className="sr-only">What a blank means</legend>
          <p className="font-medium">Some {unit} have a blank here. What does a blank mean?</p>
          {([["no", "No, they do not have it"], ["unknown", "Not asked, not examined or not known"]] as const).map(([v, l]) => (
            <label key={v} className="mt-1 flex items-center gap-2"><input type="radio" name={`blank-${draft.kind}-${draft.name}`} checked={draft.blank === v} onChange={() => onChange({ ...draft, blank: v })} />{l}</label>
          ))}
        </fieldset>
      )}
    </fieldset>
  );
}

/** The columns to merge, in the order they are trusted. */
function ColumnOrder({ draft, dataset, onChange }: { draft: Extract<Draft, { kind: "first" }>; dataset: Dataset; onChange: (d: Draft) => void }) {
  const info = new Map(describeColumns(dataset).map((c) => [c.name, c])), set = (columns: string[]) => onChange({ ...draft, columns });
  return (
    <div className="space-y-2">
      <p className="type-label">Take the first one that is filled</p>
      {draft.columns.length > 0 && (
        <ol className="divide-y divide-line rounded-control border border-line">{draft.columns.map((n, i) => (
          <li key={n} className="flex items-center gap-2 px-2 py-1 text-sm"><span className="text-ink-muted">{i + 1}.</span><span className="min-w-0 flex-1 truncate text-ink">{info.get(n)?.label ?? n}</span><span className="text-xs tabular-nums text-ink-soft">{fmt(info.get(n)?.filled ?? 0)} filled</span>
            {i > 0 && <button type="button" aria-label={`Move ${n} up`} onClick={() => set(draft.columns.map((x, k) => (k === i - 1 ? n : k === i ? draft.columns[i - 1] : x)))} className="p-1 text-ink-muted hover:text-primary"><ArrowUp className="h-3.5 w-3.5" /></button>}
            <button type="button" aria-label={`Remove ${n}`} onClick={() => set(draft.columns.filter((x) => x !== n))} className="p-1 text-ink-muted hover:text-danger-ink"><X className="h-3.5 w-3.5" /></button></li>
        ))}</ol>
      )}
      <select aria-label="Add a column" value="" onChange={(e) => e.target.value && set([...draft.columns, e.target.value])} className={`w-full ${box}`}>
        <option value="">Add a column…</option>{dataset.variables.filter((v) => !draft.columns.includes(v.name)).map((v) => <option key={v.name} value={v.name}>{v.label ? `${v.label} (${v.name})` : v.name}</option>)}
      </select>
    </div>
  );
}

/** Each answer with the group it goes into. Answers with the same group name are joined. */
function GroupEditor({ draft, dataset, onChange, open }: { draft: Extract<Draft, { kind: "group" }>; dataset: Dataset; onChange: (d: Draft) => void; open: boolean }) {
  const c = describeColumns(dataset).find((x) => x.name === draft.source);
  if (!c) return null;
  const own = (v: string) => c.variable.valueLabels?.[v] ?? v;
  const groupOf = (v: string) => draft.groups.find((g) => g.values.includes(v))?.label ?? own(v);
  const regroup = (name: (v: string) => string) => {
    const m = new Map<string, Group>();
    for (const g of draft.groups) m.set(g.label.toLowerCase(), { label: g.label, values: [] });
    for (const { value } of c.answers) { const l = name(value).trim() || own(value), k = l.toLowerCase(); if (!m.has(k)) m.set(k, { label: l, values: [] }); m.get(k)!.values.push(value); }
    onChange({ ...draft, groups: [...m.values()].filter((g) => g.values.length) });
  };
  const small = c.answers.filter((a) => a.count < SMALL).map((a) => a.value), lid = `groups-${draft.source}`;
  return (
    <details open={open} className="text-sm">
      <summary className="cursor-pointer text-xs text-primary">{open ? `Groups for ${c.label}` : "Change the groups"}</summary>
      <div className="mt-2 space-y-2">
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={draft.ordered} onChange={(e) => onChange({ ...draft, ordered: e.target.checked })} />The answers have an order, such as a grade</label>
        <datalist id={lid}>{[...new Set([...draft.groups.map((g) => g.label), "Other"])].map((l) => <option key={l} value={l} />)}</datalist>
        <ul className="max-h-72 space-y-1 overflow-y-auto">{c.answers.map((a) => (
          <li key={a.value} className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] items-center gap-2"><span className="truncate text-ink" title={own(a.value)}>{own(a.value)}</span><span className="text-right text-xs tabular-nums text-ink-soft">{fmt(a.count)}</span>
            <input key={groupOf(a.value)} defaultValue={groupOf(a.value)} list={lid} aria-label={`Group for ${own(a.value)}`} maxLength={100} className={`w-full min-w-0 ${box}`}
              onBlur={(e) => { const v = e.target.value; if (v !== groupOf(a.value)) regroup((x) => (x === a.value ? v : groupOf(x))); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></li>
        ))}</ul>
        {!draft.ordered && small.length > 1 && <button type="button" className={link} onClick={() => regroup((x) => (small.includes(x) ? "Other" : groupOf(x)))}>Put answers with fewer than {SMALL} into Other</button>}
      </div>
    </details>
  );
}

// --- Both eyes --------------------------------------------------------------------------------------------------------------------------

export function EyesCard({ start, dataset, onAdd, onGo }: { start: { pairs: EyePair[]; results: EyeResult[] }; dataset: Dataset; onAdd: (ops: Operation[], first: string) => void; onGo: (to: Exclude<Nearest, "none">) => void }) {
  const pairs = useMemo(() => eyePairs(dataset), [dataset]), unit = rowUnit(dataset);
  const [picked, setPicked] = useState(() => new Set(start.pairs.map((p) => p.right)));
  const [results, setResults] = useState<EyeResult[]>(start.results);
  const [higherWorse, setHigherWorse] = useState<Record<string, boolean>>({});
  const usable = (p: EyePair) => p.kind === "yesno" || p.kind === "number";
  const chosen = pairs.filter((p) => usable(p) && picked.has(p.right));
  const built = useMemo(() => eyeDrafts(dataset, pairs.filter((p) => picked.has(p.right)), results, higherWorse).flatMap((d) => { const r = build(dataset, d); return r.ok ? [r.built] : []; }), [dataset, pairs, picked, results, higherWorse]);
  if (unit.eyeRows) {
    return (
      <section className={card}>
        <p className="text-sm text-ink">Each eye has its own row here, so there are no right and left columns to combine. First give each patient one row, with a column for each eye.</p>
        <Button size="sm" variant="secondary" onClick={() => onGo("long_to_wide")}>Open Reshape long to wide</Button>
      </section>
    );
  }
  if (!pairs.length) return <section className={card}><p className="text-sm text-ink">No right and left eye columns were found. Name each pair the same way except for the eye, such as iop_re and iop_le, or say so in their labels.</p></section>;
  const ask = chosen.filter((p) => p.kind === "number" && worseIsHigher(p) === null && (results.includes("worse") || results.includes("better")));
  const acuity = pairs.filter((p) => p.kind === "acuity");
  return (
    <section className={card}>
      <fieldset><legend className="type-label">Measured in each eye</legend>
        {pairs.map((p) => (
          <label key={p.right} className={`flex items-start gap-2 py-0.5 text-sm ${usable(p) ? "text-ink" : "text-ink-muted"}`}><input type="checkbox" className="mt-1" disabled={!usable(p)} checked={usable(p) && picked.has(p.right)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(p.right); else n.delete(p.right); return n; })} />
            <span className="min-w-0 break-words">{p.label} <span className="type-caption">{p.right}, {p.left}{p.kind === "other" ? ". Not yes/no or a measurement" : ""}</span></span></label>
        ))}
      </fieldset>
      {acuity.length > 0 && <Warn>{acuity.map((p) => p.label).join(", ")}: visual acuity written as text, such as 6/18, CF or HM, cannot be compared between eyes yet.</Warn>}
      <fieldset><legend className="type-label">Make</legend>
        {(["yesno", "number"] as const).filter((k) => pairs.some((p) => p.kind === k)).map((k) => (
          <div key={k} className="flex flex-wrap gap-x-4">{EYE_RESULTS.filter((r) => r.kind === k).map((r) => (
            <label key={r.id} className="flex items-center gap-2 py-0.5 text-sm text-ink"><input type="checkbox" checked={results.includes(r.id)} onChange={(e) => setResults((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))} />{r.label}</label>
          ))}</div>
        ))}
      </fieldset>
      {ask.map((p) => (
        <fieldset key={p.right} className="rounded-control border border-info-line bg-info-bg p-2 text-sm text-info-ink"><legend className="sr-only">{p.label}</legend>
          <p className="font-medium">{p.label}: which value is worse?</p>
          <div className="mt-1 flex gap-4">{([[true, "Higher"], [false, "Lower"]] as const).map(([v, l]) => <label key={l} className="flex items-center gap-2"><input type="radio" name={`worse-${p.right}`} checked={higherWorse[p.stem] === v} onChange={() => setHigherWorse((s) => ({ ...s, [p.stem]: v }))} />{l}</label>)}</div>
        </fieldset>
      ))}
      {built.length > 0 && (
        <ul className="divide-y divide-line rounded-control border border-line">{built.map((b) => (
          <li key={b.names[0]} className="space-y-0.5 px-2 py-1.5 text-sm"><p className="break-all font-mono text-xs font-semibold text-ink">{b.names[0]}</p>
            <p className="text-xs text-ink-soft">{b.said.join(" ")}</p>
            <p className="text-xs tabular-nums text-ink">{b.numbers ? `${fmt(b.numbers.n)} with a value, ${few(b.numbers.min)} to ${few(b.numbers.max)}. ${fmt(b.numbers.missing)} blank.` : b.counts.map((c) => `${c.label} ${fmt(c.n)}`).join(" · ")}</p></li>
        ))}</ul>
      )}
      {built.length > 0 && <p className="type-caption">Counts are {unit.many}, not eyes.</p>}
      <Button size="sm" disabled={!built.length} onClick={() => onAdd(built.map((b) => b.op), built[0].names[0])}>{built.length ? `Add ${many(built.length, "column")}` : "Add columns"}</Button>
    </section>
  );
}

// --- Checks -----------------------------------------------------------------------------------------------------------------------------

export function ChecksCard({ studyId, datasetId, dataset, proposed, ai, rules, onRules, onShowRows, onGo }: {
  studyId: string; datasetId: string; dataset: Dataset; proposed: CheckRule[]; ai: boolean; rules: CheckRule[]; onRules: (r: CheckRule[]) => void; onShowRows: (label: string, rows: number[]) => void; onGo: (to: Exclude<Nearest, "none">) => void;
}) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(0);
  const same = (s: string) => s.replace(/\s+/g, ""), have = new Set(rules.map((r) => same(r.expr)));
  const left = proposed.filter((r) => !have.has(same(r.expr)));
  const results = useMemo(() => proposed.map((r) => runCheck(dataset, r)).sort((a, b) => b.failing.length - a.failing.length), [proposed, dataset]);
  const picked = left.filter((r) => !off.has(r.id));
  async function keep() {
    setBusy(true); setError(null);
    const r = await saveChecks(studyId, datasetId, [...rules, ...picked]).catch(() => ({ ok: false as const, error: "The checks could not be saved. Try again." }));
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setKept((k) => k + picked.length); onRules(r.data);
  }
  return (
    <section className={card}>
      {ai && <div className="flex justify-end"><AiLabel note="AI wrote these rules. ToProt ran each one on your data." /></div>}
      {left.length > 0 ? (
        <ul className="divide-y divide-line">{results.filter((r) => left.includes(r.rule)).map((r) => (
          <li key={r.rule.id} className="flex items-start gap-2 py-2 text-sm"><input type="checkbox" className="mt-1" aria-label={`Keep ${r.rule.name}`} checked={!off.has(r.rule.id)} onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(r.rule.id); else n.add(r.rule.id); return n; })} />
            <div className="min-w-0 flex-1"><p className="text-ink">{r.rule.name}</p>
              <p className={`text-xs ${r.failing.length ? "text-warning-ink" : "text-ink-soft"}`}>{r.error ?? (r.failing.length ? `${many(r.failing.length, "row")} ${r.failing.length === 1 ? "breaks" : "break"} this` : "No row breaks this")}{r.unknown ? `. ${fmt(r.unknown)} not checked, because of blanks` : ""}</p>
              <p className="break-all font-mono text-[11px] text-ink-muted">{r.rule.expr}</p></div>
            {r.failing.length > 0 && <button type="button" className={`flex-none ${link}`} onClick={() => onShowRows(r.rule.name, r.failing)}>Show rows</button>}</li>
        ))}</ul>
      ) : !kept && <p className="text-sm text-ink">There is no new check to suggest. Checks come from valid ranges, skip logic and the order of dates. Set valid ranges in Variables to get more.</p>}
      {kept > 0 && <p role="status" className="flex items-center gap-2 text-sm text-success-ink"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{many(kept, "check")} saved with this dataset. <button type="button" className="text-xs font-medium underline" onClick={() => onGo("checks")}>Open Checks</button></p>}
      {error && <Problem>{error}</Problem>}
      {left.length > 0 && <Button size="sm" loading={busy} disabled={!picked.length} onClick={() => void keep()}>{picked.length ? `Keep ${many(picked.length, "check")}` : "Keep checks"}</Button>}
    </section>
  );
}

// --- The protocol -----------------------------------------------------------------------------------------------------------------------

export function ProtocolCard({ dataset, protocol, onGo }: { dataset: Dataset; protocol: ProtocolVarsProp | null; onGo: (to: Exclude<Nearest, "none">) => void }) {
  const m = useMemo(() => (protocol ? compareProtocol(dataset, protocol.vars, protocol.links, protocol.elsewhere) : null), [dataset, protocol]);
  if (!m || !protocol?.vars.length) return <section className={card}><p className="text-sm text-ink">The protocol has no variables yet. Add them in the Protocol section, then compare again.</p></section>;
  const notes = m.found.filter((f) => f.note), unlinked = m.found.filter((f) => !f.linked);
  const part = (title: string, rows: ReactNode[], open = true) => rows.length > 0 && <details open={open} className="text-sm"><summary className="cursor-pointer font-medium text-ink">{title}</summary><ul className="mt-1 max-h-60 space-y-1 overflow-y-auto text-ink-soft">{rows}</ul></details>;
  return (
    <section className={card}>
      <p className="text-sm text-ink">{m.found.length} of {many(protocol.vars.length, "protocol variable")} {protocol.vars.length === 1 ? "has" : "have"} a column here, in {many(nRows(dataset), "row")}.</p>
      {part(`In the protocol, not here (${m.missing.length})`, m.missing.map((x) => <li key={x.variable.slug}>{x.variable.name}{x.elsewhere && <span className="type-caption"> linked in {x.elsewhere}</span>}</li>))}
      {part(`The type does not fit (${notes.length})`, notes.map((f) => <li key={f.variable.slug}><span className="text-ink">{f.column}</span>: {f.note}</li>))}
      {part(`Same name, not linked yet (${unlinked.length})`, unlinked.map((f) => <li key={f.variable.slug}>{f.variable.name}: <span className="text-ink">{f.column}</span></li>))}
      {part(`Here, not in the protocol (${m.extra.length})`, m.extra.map((n) => <li key={n} className="break-all">{n}</li>), false)}
      {(unlinked.length > 0 || m.missing.length > 0) && <Button size="sm" variant="secondary" onClick={() => onGo("variables")}>Link them in Variables</Button>}
    </section>
  );
}

/** Each objective's planned analyses: ready, already run, or the step that would make it ready. No AI. */
export function ReadyCard({ dataset, planned, objectives, roles, protocol, onFix, onGo }: {
  dataset: Dataset; planned: PlannedItem[]; objectives: ObjectiveOption[]; roles: Roles | null; protocol: ProtocolVarsProp | null;
  onFix: (fix: Fix) => void; onGo: (to: Exclude<Nearest, "none">) => void;
}) {
  const names = useMemo(() => Object.fromEntries((protocol?.links ?? []).map((l) => [l.column, protocol?.vars.find((v) => v.slug === l.slug)?.name ?? ""])), [protocol]);
  const list = useMemo(() => readiness(dataset, planned, objectives, roles, protocol?.definitions ?? [], names), [dataset, planned, objectives, roles, protocol, names]);
  if (!planned.length) return <section className={card}><p className="text-sm text-ink">{objectives.length ? "The protocol plans no analysis yet. Add them in the protocol's analysis plan, then check again." : "This dataset has no protocol with objectives to check against."}</p></section>;
  const ready = list.flatMap((o) => o.items).filter((i) => i.state !== "fix").length, all = list.flatMap((o) => o.items).length;
  return (
    <section className={card}>
      <p className="text-sm text-ink">{ready === all ? `All ${many(all, "planned analysis", "planned analyses")} can run.` : `${fmt(ready)} of ${many(all, "planned analysis", "planned analyses")} can run.`}</p>
      {list.map((o) => (
        <div key={o.ref || "none"} className="space-y-1.5">
          <h4 className="text-xs font-medium text-ink">{o.title}</h4>
          {!o.items.length && <p className="type-caption">No analysis planned.</p>}
          <ul className="space-y-1.5">{o.items.map((i) => (
            <li key={i.index} className="flex items-start gap-2 text-sm">
              {i.state === "fix" ? <AlertCircle className="mt-0.5 h-4 w-4 flex-none text-warning-ink" aria-label="Not ready" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-success-ink" aria-label={i.state === "done" ? "Done" : "Ready"} />}
              <div className="min-w-0 flex-1"><p className="text-ink">{i.methodLabel}</p><p className="text-xs text-ink-soft">{i.text}</p>
                {i.fix && <button type="button" onClick={() => onFix(i.fix!)} className={link}>{i.fix.task === "protocol" ? "Compare with the protocol" : "Make it ready"}</button>}</div>
            </li>
          ))}</ul>
        </div>
      ))}
      {ready < all && <p className="type-caption">A column you make here is not linked to the protocol yet. Link it in Variables so the planned analysis uses it.</p>}
      {ready < all && <Button size="sm" variant="secondary" onClick={() => onGo("variables")}>Open Variables</Button>}
    </section>
  );
}

/** Labels and missing codes from the project's questionnaires or protocol, for every column that matches, in one step. No AI. */
export function CodesCard({ studyId, dataset, onAdd, onGo }: { studyId: string; dataset: Dataset; onAdd: (ops: Operation[], name: string) => void; onGo: (to: Exclude<Nearest, "none">) => void }) {
  const [books, setBooks] = useState<Codebook[] | null>(null), [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState(""), [added, setAdded] = useState(false);
  useEffect(() => {
    let live = true;
    listCodebooks(studyId).then((r) => { if (!live) return; if (r.ok) setBooks(r.data); else setError(r.error); }).catch(() => live && setError("The codebooks could not be loaded."));
    return () => { live = false; };
  }, [studyId]);
  // The codebook that labels most columns first.
  const ranked = useMemo(() => (books ?? []).map((b) => ({ b, ...labelOps(dataset, b.entries) })).sort((a, b) => b.matched.length - a.matched.length), [books, dataset]);
  const cur = ranked.find((x) => x.b.id === pick) ?? ranked[0];
  if (error) return <section className={card}><Problem>{error}</Problem></section>;
  if (!books) return <section className={card}><p className="text-sm text-ink-soft">Reading your questionnaires…</p></section>;
  if (!cur || !cur.ops.length) return (
    <section className={card}><p className="text-sm text-ink">{books.length ? "No column matches a variable in your questionnaires or protocol, or the labels are already there." : "This project has no questionnaire or protocol variables to label from."}</p>
      <Button size="sm" variant="secondary" onClick={() => onGo("variables")}>Label them in Variables</Button></section>
  );
  const info = new Map(describeColumns(dataset).map((c) => [c.name, c]));
  const missing = cur.ops.filter((o) => o.op === "set_variable" && "missingCodes" in (o as { patch: object }).patch).length;
  return (
    <section className={card}>
      {ranked.length > 1 && <label className="type-label block">From
        <select value={cur.b.id} onChange={(e) => { setPick(e.target.value); setAdded(false); }} className={`mt-1 w-full ${box}`}>{ranked.map((x) => <option key={x.b.id} value={x.b.id}>{x.b.title} ({x.matched.length})</option>)}</select></label>}
      <p className="text-sm text-ink">{many(cur.matched.length, "column")} get{cur.matched.length === 1 ? "s" : ""} labels{missing ? `, and ${fmt(missing)} get${missing === 1 ? "s" : ""} missing codes such as 88 Don't know and 99 Refused` : ""}.</p>
      <p className="text-xs text-ink-soft">{cur.matched.slice(0, 8).map((n) => info.get(n)?.label ?? n).join(", ")}{cur.matched.length > 8 ? `, and ${fmt(cur.matched.length - 8)} more` : ""}</p>
      {added ? <p className="flex items-center gap-1 text-sm text-success-ink"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Added to your unsaved steps.</p>
        : <Button size="sm" onClick={() => { onAdd(cur.ops, cur.matched[0]); setAdded(true); }}>Add the labels</Button>}
    </section>
  );
}
