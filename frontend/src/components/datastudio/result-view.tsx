"use client";

import { useRef, useState } from "react";
import { AlertTriangle, BarChart3, CheckCircle2, ClipboardCopy, Download, HelpCircle, Info, Maximize2, Rows3, Table2, XCircle } from "lucide-react";
import { FloatingPanel, type PanelView } from "@/components/ds/floating-panel";
import type { AnalysisResult, ResultTable, TableCell } from "@/lib/datastudio/engine/common";
import { resultToCsv, tableToCsv } from "@/lib/datastudio/export";
import { stackRows, tableText } from "@/lib/datastudio/phone";
import { DEFAULT_REPORT, formatCell, type ReportStyle } from "@/lib/datastudio/report-style";
import { Chart, download, pngBlob, svgString } from "./chart";
import { More } from "@/components/ds/more";

export { DEFAULT_REPORT, formatCell, type ReportStyle };

/** HTML for pasting into Word or the ToProt manuscript editor (both accept HTML tables from the clipboard). */
export function tableHtml(t: ResultTable, st: ReportStyle): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  // A category row starts with spaces under its variable; Word and the browser both drop leading spaces, so it is indented instead.
  const td = (text: string, k: number) => `<td${k === 0 && /^ /.test(text) ? ` style="padding-left:${text.search(/\S/) * 4}pt"` : ""}>${esc(text.trimStart())}</td>`;
  return `<table><caption>${esc(t.title)}</caption><thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c, k) => td(formatCell(c, t.kinds?.[k], st), k)).join("")}</tr>`).join("")}</tbody></table>${(t.notes ?? []).map((n) => `<p><small>${esc(n)}</small></p>`).join("")}`;
}

async function copyHtml(html: string, text: string) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
  } catch { await navigator.clipboard.writeText(text); }
}

const STATUS = {
  met: { icon: CheckCircle2, cls: "text-success-ink", label: "Met" },
  violated: { icon: XCircle, cls: "text-danger-ink", label: "Concern" },
  check: { icon: HelpCircle, cls: "text-warning-ink", label: "Check" },
  info: { icon: Info, cls: "text-info-ink", label: "Note" },
} as const;

/** onSaveChart, when given, offers each chart for Writing as a linked figure (it saves a reference to this result's chart). */
export function ResultView({ result, style, canExport, onExport, onSaveChart, figuresFirst = false }: { result: AnalysisResult; style: ReportStyle; canExport: (f: "csv" | "svg" | "png") => Promise<boolean>; onExport?: () => void; onSaveChart?: (index: number) => Promise<string | null>;
  /** Figures straight under the heading, as in the results panel after a meta-analysis, where the forest plot is what people look for first. */
  figuresFirst?: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  const flash = (k: string) => { setCopied(k); setTimeout(() => setCopied(null), 1500); };
  const figures = result.charts.length > 0 && <div className={`grid gap-4 ${figuresFirst ? "" : "lg:grid-cols-2"}`}>{result.charts.map((c, i) => <ChartCard key={i} chart={c} canExport={canExport} onSave={onSaveChart ? () => onSaveChart(i) : undefined} />)}</div>;
  return (
    <article className="space-y-5" aria-label={result.title}>
      <header>
        <p className="type-eyebrow">Computed result</p>
        <h3 className="type-card mt-1">{result.title}</h3>
        <p className="type-support mt-1">N used {result.n.used.toLocaleString("en-GB")} of {result.n.total.toLocaleString("en-GB")}{result.n.excluded ? ` (${result.n.excluded} excluded for missing values)` : ""}.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="inline-flex items-center gap-1 text-sm text-primary hover:underline" onClick={async () => { if (await canExport("csv")) { download(`${result.title}.csv`, resultToCsv(result), "text/csv"); onExport?.(); } }}><Download className="h-4 w-4" aria-hidden="true" />All tables (CSV)</button>
        </div>
      </header>

      {result.warnings.length > 0 && (
        <ul className="space-y-1.5">
          {result.warnings.map((w, i) => (
            <li key={i} className={`flex gap-2 rounded-control border p-2 text-sm ${w.level === "warning" ? "border-warning-line bg-warning-bg text-warning-ink" : "border-info-line bg-info-bg text-info-ink"}`}>
              {w.level === "warning" ? <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" /> : <Info className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />}<span><span className="sr-only">{w.level}: </span>{w.text}</span>
            </li>
          ))}
        </ul>
      )}

      {figuresFirst && figures}

      {result.tables.map((t, ti) => <TableBlock key={ti} table={t} style={style} canExport={canExport} copied={copied === `t${ti}`} onCopied={() => flash(`t${ti}`)} />)}

      {result.assumptions.length > 0 && (
        <section aria-label="Assumption checks" className="rounded-control border border-line p-3">
          <h4 className="text-sm font-semibold text-ink">Assumptions and diagnostics</h4>
          <ul className="mt-2 space-y-2">
            {result.assumptions.map((a, i) => { const S = STATUS[a.status]; return (
              <li key={i} className="flex gap-2 text-sm"><S.icon className={`mt-0.5 h-4 w-4 flex-none ${S.cls}`} aria-hidden="true" /><span><span className="font-medium text-ink">{a.name}</span> <span className={`text-xs font-semibold ${S.cls}`}>({S.label})</span>: <span className="text-ink-soft">{a.detail}</span></span></li>
            ); })}
          </ul>
        </section>
      )}

      {!figuresFirst && figures}

      <section className="rounded-control border border-line bg-canvas p-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-ink">Methods text</h4>
          <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={async () => { await navigator.clipboard.writeText(result.methodsText); flash("m"); }}><ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />{copied === "m" ? "Copied" : "Copy"}</button>
        </div>
        <p className="mt-1 text-sm text-ink-soft">{result.methodsText}</p>
      </section>
    </article>
  );
}

function TableBlock({ table: t, style, canExport, copied, onCopied }: { table: ResultTable; style: ReportStyle; canExport: (f: "csv" | "svg" | "png") => Promise<boolean>; copied: boolean; onCopied: () => void }) {
  // On a phone a wide table reads best as one card per row; the full table is one tap away and still scrolls sideways.
  const [asTable, setAsTable] = useState(false);
  const fmt = (c: TableCell, kind: string | undefined) => formatCell(c, kind, style);
  const wide = t.columns.length > 2;
  // A combined table (crude and adjusted side by side) has to fit beside the history, so its headings wrap and its cells sit closer.
  const tight = t.columns.length >= 7 && (t.kinds?.filter((k) => k === "text").length ?? 0) >= 4;
  return (
    <section className="rounded-control border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-3 py-2">
        <h4 className="text-sm font-semibold text-ink">{t.title}</h4>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="inline-flex items-center gap-1 py-1 text-xs text-primary hover:underline" onClick={async () => { await copyHtml(tableHtml(t, style), tableText(t, fmt)); onCopied(); }}><ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />{copied ? "Copied" : <><span className="sm:hidden">Copy table</span><span className="hidden sm:inline">Copy for Word or manuscript</span></>}</button>
          <button type="button" className="inline-flex items-center gap-1 py-1 text-xs text-primary hover:underline" onClick={async () => { if (await canExport("csv")) download(`${t.title}.csv`, tableToCsv(t), "text/csv"); }}><Download className="h-3.5 w-3.5" aria-hidden="true" />CSV</button>
          {wide && <button type="button" aria-pressed={asTable} className="inline-flex items-center gap-1 py-1 text-xs text-primary hover:underline sm:hidden" onClick={() => setAsTable((v) => !v)}>{asTable ? <><Rows3 className="h-3.5 w-3.5" aria-hidden="true" />Cards</> : <><Table2 className="h-3.5 w-3.5" aria-hidden="true" />Table</>}</button>}
        </div>
      </div>
      {wide && !asTable && (
        <ul className="divide-y divide-line sm:hidden" aria-label={`${t.title}, one card per row`}>
          {stackRows(t, fmt).map((r, i) => (
            <li key={i} className="px-3 py-2">
              <p className="text-sm font-medium text-ink">{r.heading}</p>
              <dl className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-sm">
                {r.items.map((it, k) => <div key={k} className="contents"><dt className="truncate text-ink-soft">{it.label}</dt><dd className="text-right tabular-nums text-ink">{it.value}</dd></div>)}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <div className={`overflow-x-auto ${wide && !asTable ? "hidden sm:block" : ""}`}>
        <table className="min-w-full text-sm">
          <thead><tr>{t.columns.map((c, k) => <th key={k} scope="col" className={`border-b border-line py-2 align-bottom font-medium ${tight ? "px-1.5 text-[13px] leading-snug" : "whitespace-nowrap px-3"} text-ink-soft ${k === 0 ? "sticky left-0 bg-surface text-left" : "text-right"}`}>{c}</th>)}</tr></thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                {r.map((c, k) => <td key={k} className={`whitespace-nowrap py-1.5 tabular-nums ${tight ? "px-1.5 text-[13px]" : "px-3"} ${typeof c === "number" || k > 0 ? "text-right" : "text-left"} ${k === 0 ? "sticky left-0 bg-surface text-ink" : "text-ink-soft"} ${k === 0 && typeof c === "string" && c.startsWith(" ") ? (tight ? "pl-5" : "pl-7") : ""}`}>{formatCell(c, t.kinds?.[k], style)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {t.notes?.length ? <div className="space-y-1 border-t border-line px-3 py-2">{t.notes.map((n, i) => <p key={i} className="type-caption">{n}</p>)}</div> : null}
    </section>
  );
}

export function ChartCard({ chart, canExport, onSave }: { chart: AnalysisResult["charts"][number]; canExport: (f: "csv" | "svg" | "png") => Promise<boolean>; onSave?: () => Promise<string | null> }) {
  const ref = useRef<SVGSVGElement>(null);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | string>("idle");
  // Enlarge opens the figure over the page, the whole screen at first; it can be made smaller or minimised to a bar and opened again.
  const [big, setBig] = useState<PanelView | null>(null);
  return (
    <figure className="rounded-control border border-line bg-surface p-2">
      <Chart ref={ref} chart={chart} />
      <figcaption className="mt-1 flex flex-wrap items-center justify-end gap-3 text-xs">
        <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => setBig("full")} aria-label={`Enlarge ${chart.title}`}><Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />Enlarge</button>
        {onSave && (saved === "saved" ? <span className="text-ink-soft" role="status">Saved for Writing</span>
          : <button type="button" disabled={saved === "saving"} className="text-primary hover:underline disabled:opacity-50" onClick={async () => { setSaved("saving"); const err = await onSave(); setSaved(err ?? "saved"); }}>Save for Writing</button>)}
        {onSave && saved !== "idle" && saved !== "saving" && saved !== "saved" && <span role="alert" className="text-danger-ink">{saved}</span>}
        <More label="Download" closeOnPick buttonClassName="inline-flex items-center gap-0.5 text-primary hover:underline" className="justify-end gap-3">
          <button type="button" className="text-primary hover:underline" onClick={async () => { if (ref.current && (await canExport("svg"))) download(`${chart.title}.svg`, svgString(ref.current, 640, 420), "image/svg+xml"); }}>SVG</button>
          <button type="button" className="text-primary hover:underline" onClick={async () => { if (ref.current && (await canExport("png"))) download(`${chart.title}.png`, await pngBlob(ref.current, 640, 420, 3.125)); }}>PNG (300 dpi)</button>
        </More>
      </figcaption>
      {big && (
        <FloatingPanel label="Figure" title={chart.title} view={big} onView={setBig} onClose={() => setBig(null)} layer="z-[70]"
          minText={chart.title} minIcon={<BarChart3 className="h-4 w-4 flex-none text-primary" aria-hidden="true" />}>
          <div className="overflow-auto rounded-control bg-white p-2"><Chart chart={chart} grow /></div>
        </FloatingPanel>
      )}
    </figure>
  );
}
