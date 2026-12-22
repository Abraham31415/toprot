"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Tags } from "lucide-react";
import { listCodebooks } from "@/app/studies/[id]/data/actions";
import { bulkOps, labelOps, type Codebook } from "@/lib/datastudio/codebook";
import type { Operation } from "@/lib/datastudio/transform";
import { MEASURES, ROLES, type Dataset, type Variable } from "@/lib/datastudio/types";

const parseLabels = (s: string): Record<string, string> | null => {
  const out: Record<string, string> = {};
  for (const part of s.split(/;|\n/)) { const m = part.match(/^\s*([^=]+?)\s*=\s*(.+?)\s*$/); if (m) out[m[1]] = m[2]; }
  return Object.keys(out).length ? out : null;
};
const labelsText = (v: Variable) => (v.valueLabels ? Object.entries(v.valueLabels).map(([k, l]) => `${k}=${l}`).join("; ") : "");

type Field = { key: string; label: string; node: React.ReactNode };

/**
 * Variable view (like SPSS): every property of every variable, editable, each change recorded as a step. On a computer it is a table;
 * on a phone each variable is a card that opens to its properties. Tools above it label columns from a questionnaire or the protocol
 * in one step, and set missing codes or the measurement level on many variables at once.
 */
export function VariableView({ studyId, dataset, editable, onOps }: { studyId: string; dataset: Dataset; editable: boolean; onOps: (ops: Operation[]) => void }) {
  const patch = (name: string, p: Record<string, unknown>) => onOps([{ op: "set_variable", name, patch: p } as Operation]);
  const cls = "w-full rounded border border-line-strong bg-surface px-2 py-1 text-sm md:border-transparent md:bg-transparent md:px-1 md:py-0.5 md:text-xs md:hover:border-line-strong md:focus:border-primary";
  const fields = (v: Variable): Field[] => [
    { key: "name", label: "Name", node: <input key={v.name} aria-label={`Name of ${v.name}`} disabled={!editable} defaultValue={v.name} className={`${cls} font-medium`} onBlur={(e) => { const to = e.target.value.trim(); if (to && to !== v.name) onOps([{ op: "rename", from: v.name, to }]); }} /> },
    { key: "label", label: "Label", node: <input aria-label={`Label of ${v.name}`} disabled={!editable} defaultValue={v.label ?? ""} className={cls} onBlur={(e) => e.target.value !== (v.label ?? "") && patch(v.name, { label: e.target.value })} /> },
    { key: "type", label: "Type", node: <select aria-label={`Type of ${v.name}`} disabled={!editable} value={v.type} className={cls} onChange={(e) => patch(v.name, { type: e.target.value })}><option value="numeric">Numeric</option><option value="string">Text</option><option value="date">Date</option></select> },
    { key: "measure", label: "Measure", node: <select aria-label={`Measurement level of ${v.name}`} disabled={!editable} value={v.measure} className={cls} onChange={(e) => patch(v.name, { measure: e.target.value })}>{MEASURES.filter((m) => v.type !== "string" || m !== "scale").map((m) => <option key={m} value={m}>{m}</option>)}</select> },
    { key: "role", label: "Role", node: <select aria-label={`Role of ${v.name}`} disabled={!editable} value={v.role ?? "none"} className={cls} onChange={(e) => patch(v.name, { role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}</select> },
    { key: "labels", label: "Value labels (1=Male; 2=Female)", node: <input aria-label={`Value labels of ${v.name}`} disabled={!editable} defaultValue={labelsText(v)} className={`${cls} md:min-w-48`} onBlur={(e) => e.target.value !== labelsText(v) && patch(v.name, { valueLabels: parseLabels(e.target.value) })} /> },
    { key: "missing", label: "Missing codes", node: <input aria-label={`Missing codes of ${v.name}`} disabled={!editable} defaultValue={(v.missingCodes ?? []).join("; ")} className={cls} onBlur={(e) => { const codes = e.target.value.split(";").map((x) => x.trim()).filter(Boolean).map((x) => (v.type === "numeric" && Number.isFinite(Number(x)) ? Number(x) : x)); if (codes.join(";") !== (v.missingCodes ?? []).join(";")) patch(v.name, { missingCodes: codes.length ? codes : null }); }} /> },
    ...(["validMin", "validMax", "decimals"] as const).map((k) => ({ key: k, label: k === "validMin" ? "Valid min" : k === "validMax" ? "Valid max" : "Decimals",
      node: <input aria-label={`${k} of ${v.name}`} type="number" disabled={!editable || v.type !== "numeric"} defaultValue={v[k] ?? ""} className={`${cls} md:w-20`} onBlur={(e) => { const val = e.target.value === "" ? null : Number(e.target.value); if (val !== (v[k] ?? null)) patch(v.name, { [k]: val }); }} /> })),
    { key: "link", label: "Protocol link", node: <input aria-label={`Protocol link of ${v.name}`} disabled={!editable} defaultValue={v.protocolLink ?? ""} placeholder="e.g. Primary outcome" className={cls} onBlur={(e) => e.target.value !== (v.protocolLink ?? "") && patch(v.name, { protocolLink: e.target.value })} /> },
    { key: "formula", label: "Formula", node: <span className="block max-w-56 truncate px-1 text-xs text-ink-muted" title={v.formula}>{v.formula ?? ""}</span> },
  ];
  const [open, setOpen] = useState<string | null>(null);
  const head = fields(dataset.variables[0] ?? ({ name: "", type: "numeric", measure: "scale", role: "none" } as Variable));

  return (
    <div className="space-y-3">
      {editable && <Tools studyId={studyId} dataset={dataset} onOps={onOps} />}
      {/* Phone: one card per variable, opened to edit. */}
      <ul className="divide-y divide-line rounded-control border border-line md:hidden">
        {dataset.variables.map((v) => (
          <li key={v.name}>
            <button type="button" onClick={() => setOpen(open === v.name ? null : v.name)} aria-expanded={open === v.name} className="flex w-full items-center gap-2 px-3 py-2 text-left">
              {open === v.name ? <ChevronDown className="h-4 w-4 flex-none" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 flex-none" aria-hidden="true" />}
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{v.name}</span>{v.label && <span className="block truncate text-xs text-ink-soft">{v.label}</span>}</span>
              <span className="type-caption">{v.type} · {v.measure}</span>
            </button>
            {open === v.name && (
              <div className="grid gap-2 px-3 pb-3">
                {fields(v).map((f) => <label key={f.key} className="type-label block">{f.label}<div className="mt-1">{f.node}</div></label>)}
              </div>
            )}
          </li>
        ))}
      </ul>
      {/* Larger screens: the full table. */}
      <div className="hidden overflow-x-auto rounded-control border border-line md:block">
        <table className="min-w-full text-xs">
          <thead className="bg-surface-soft text-left text-ink"><tr>{head.map((f) => <th key={f.key} scope="col" className="whitespace-nowrap px-2 py-2 font-semibold">{f.label}</th>)}</tr></thead>
          <tbody>
            {dataset.variables.map((v) => (
              <tr key={v.name} className="border-t border-line align-top">{fields(v).map((f) => <td key={f.key} className="px-1 py-1">{f.node}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Labels from a codebook, and one setting on many variables at once. Both add ordinary steps that can be undone before saving. */
function Tools({ studyId, dataset, onOps }: { studyId: string; dataset: Dataset; onOps: (ops: Operation[]) => void }) {
  const [books, setBooks] = useState<Codebook[] | null>(null);
  const [book, setBook] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [codes, setCodes] = useState("");
  const [measure, setMeasure] = useState("");
  const [q, setQ] = useState("");

  async function loadBooks() {
    if (books) return;
    const r = await listCodebooks(studyId);
    if (!r.ok) { setMsg(r.error); setBooks([]); return; }
    setBooks(r.data); setBook(r.data[0]?.id ?? "");
  }
  function applyBook() {
    const b = books?.find((x) => x.id === book);
    if (!b) return;
    const { ops, matched } = labelOps(dataset, b.entries);
    if (!ops.length) { setMsg("No column matched a variable in that codebook, or the labels are already there."); return; }
    onOps(ops);
    setMsg(`Labels added to ${matched.length} variable${matched.length === 1 ? "" : "s"}: ${matched.slice(0, 8).join(", ")}${matched.length > 8 ? ", …" : ""}. Save the version to keep them.`);
  }
  function applyBulk() {
    const ops = bulkOps(dataset, names, { missingCodes: codes.split(";").map((x) => x.trim()).filter(Boolean), measure: measure || undefined });
    if (!ops.length) { setMsg("Nothing to change for those variables."); return; }
    onOps(ops);
    setMsg(`Changed ${ops.length} variable${ops.length === 1 ? "" : "s"}. Save the version to keep it.`);
    setNames([]); setCodes(""); setMeasure("");
  }
  const shown = dataset.variables.filter((v) => !q || `${v.name} ${v.label ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <details className="rounded-control border border-line bg-canvas p-3" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) void loadBooks(); }}>
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink"><Tags className="h-4 w-4 text-primary" aria-hidden="true" />Labels from a questionnaire or the protocol</summary>
        <p className="type-caption mt-1">Matches columns by name (also Kobo and ODK group/question names) and adds labels, value labels, missing codes and valid ranges. What a column already has is kept.</p>
        {books === null ? <p className="type-caption mt-2">Loading…</p> : books.length === 0 ? <p className="type-caption mt-2">This project has no saved questionnaire or protocol variables yet.</p> : (
          <div className="mt-2 flex flex-wrap gap-2">
            <select value={book} onChange={(e) => setBook(e.target.value)} aria-label="Codebook" className="min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm">{books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</select>
            <button type="button" onClick={applyBook} className="rounded-control border border-line-strong px-3 py-1.5 text-sm text-primary">Add labels</button>
          </div>
        )}
      </details>
      <details className="rounded-control border border-line bg-canvas p-3">
        <summary className="cursor-pointer text-sm font-medium text-ink">Set on several variables</summary>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find variables" aria-label="Find variables" className="mt-2 w-full rounded-control border border-line-strong px-2 py-1.5 text-sm" />
        <div className="mt-1 flex items-center gap-3 text-xs"><button type="button" className="text-primary underline" onClick={() => setNames([...new Set([...names, ...shown.map((v) => v.name)])])}>Select shown</button><button type="button" className="text-primary underline" onClick={() => setNames([])}>Clear</button><span className="type-caption">{names.length} selected</span></div>
        <ul className="mt-1 max-h-40 overflow-y-auto rounded-control border border-line bg-surface p-1">
          {shown.map((v) => <li key={v.name}><label className="flex items-center gap-2 rounded px-1 py-0.5 text-sm"><input type="checkbox" checked={names.includes(v.name)} onChange={(e) => setNames(e.target.checked ? [...names, v.name] : names.filter((x) => x !== v.name))} />{v.name}</label></li>)}
        </ul>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="type-label">Add missing codes<input value={codes} onChange={(e) => setCodes(e.target.value)} placeholder="88; 99" className="mt-1 w-full rounded-control border border-line-strong px-2 py-1.5 text-sm" /></label>
          <label className="type-label">Measurement level<select value={measure} onChange={(e) => setMeasure(e.target.value)} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm"><option value="">Unchanged</option>{MEASURES.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
        </div>
        <button type="button" disabled={!names.length || (!codes.trim() && !measure)} onClick={applyBulk} className="mt-2 rounded-control border border-line-strong px-3 py-1.5 text-sm text-primary disabled:opacity-50">Apply to {names.length} variable{names.length === 1 ? "" : "s"}</button>
      </details>
      {msg && <p role="status" className="rounded-control border border-info-line bg-info-bg p-2 text-sm text-info-ink lg:col-span-2">{msg}</p>}
    </div>
  );
}
